import ExpoModulesCore
import UIKit

private final class WorkspaceTabBar: UITabBar {
  /// The row of tabs, and whether the selected tab's pill reaches its neighbours' icons.
  var onContentLayout: ((CGRect, Bool) -> Void)?
  var onAddPointerInteraction: ((UIPointerInteraction) -> Void)?

  override func addInteraction(_ interaction: any UIInteraction) {
    super.addInteraction(interaction)
    if let pointerInteraction = interaction as? UIPointerInteraction {
      onAddPointerInteraction?(pointerInteraction)
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    // iOS 26.6 doesn't copy item identifiers onto its tab buttons; the bar holds no other controls.
    let identified = tabButtons(in: self) { $0.accessibilityIdentifier?.hasPrefix("workspace-tab-") == true }
    let candidates = identified.isEmpty ? tabButtons(in: self) { _ in true } : identified
    // Pressing a tab adds a magnified copy of the row for the glass lens, without identifiers.
    // Sizing compose from it leaves compose enlarged until the bar lays out again.
    // The copy is many points larger; the tolerance only absorbs conversion rounding.
    let buttons = candidates.filter {
      let size = convert($0.bounds, from: $0).size
      return abs(size.width - $0.bounds.width) < 1 && abs(size.height - $0.bounds.height) < 1
    }
    let row = buttons.reduce(CGRect.null) { $0.union(convert($1.bounds, from: $1)) }
    if !row.isNull { onContentLayout?(row, isCrowded(buttons)) }
  }

  // UIKit overlaps neighbouring tabs by a fixed amount, and draws the pill as wide as its tab.
  private func isCrowded(_ buttons: [UIView]) -> Bool {
    let frames = buttons.map { convert($0.bounds, from: $0) }.sorted { $0.midX < $1.midX }
    guard let first = frames.first, let next = frames.first(where: { $0.midX - first.midX > 1 }) else { return false }
    return first.width / 2 > next.midX - first.midX - 16
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    invalidateIntrinsicContentSize()
  }

  private func tabButtons(in view: UIView, matching match: (UIView) -> Bool) -> [UIView] {
    view.subviews.filter { !$0.isHidden }.flatMap { subview in
      if subview is UIControl, match(subview) { return [subview] }
      return tabButtons(in: subview, matching: match)
    }
  }
}

/// The tabs where UITabBar has too little room or is too tall: the same glass, with a pill no wider
/// than its tab.
@available(iOS 26.0, *)
private final class CrowdedTabBar: UIVisualEffectView, UIGestureRecognizerDelegate {
  private final class Segments: UISegmentedControl {
    override func layoutSubviews() {
      super.layoutSubviews()
      // The control's own gray track, which would show as a second capsule on the glass.
      for case let track as UIImageView in subviews { track.isHidden = true }
    }
  }

  private let segments = Segments()
  var onSelect: ((Int) -> Void)?
  var onReselect: ((Int) -> Void)?

  init() {
    let glass = UIGlassEffect(style: .regular)
    glass.isInteractive = true
    super.init(effect: glass)
    cornerConfiguration = .capsule()
    segments.setDividerImage(UIImage(), forLeftSegmentState: .normal, rightSegmentState: .normal, barMetrics: .default)
    segments.selectedSegmentTintColor = UIColor { UIColor(white: 0, alpha: $0.userInterfaceStyle == .dark ? 0.7 : 0.09) }
    segments.addAction(UIAction { [weak self] _ in
      guard let self else { return }
      onSelect?(segments.selectedSegmentIndex)
    }, for: .valueChanged)
    // A segmented control stays silent when its selected segment is tapped, which a tab bar reports.
    let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
    tap.cancelsTouchesInView = false
    tap.delegate = self
    segments.addGestureRecognizer(tap)
    contentView.addSubview(segments)
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  func show(_ images: [UIImage], selected: Int?) {
    if segments.numberOfSegments != images.count {
      segments.removeAllSegments()
      for (index, image) in images.enumerated() { segments.insertSegment(with: image, at: index, animated: false) }
    } else {
      for (index, image) in images.enumerated() { segments.setImage(image, forSegmentAt: index) }
    }
    segments.selectedSegmentIndex = selected ?? UISegmentedControl.noSegment
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let inset: CGFloat = bounds.height > T3SidebarTabBarView.denseHeight ? 8 : 4
    segments.frame = bounds.insetBy(dx: inset, dy: inset)
  }

  @objc private func tapped(_ tap: UITapGestureRecognizer) {
    guard segments.numberOfSegments > 0, segments.bounds.width > 0 else { return }
    let index = Int(tap.location(in: segments).x / segments.bounds.width * CGFloat(segments.numberOfSegments))
    onReselect?(min(max(index, 0), segments.numberOfSegments - 1))
  }

  func gestureRecognizer(_: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith _: UIGestureRecognizer) -> Bool { true }
}

final class T3SidebarTabBarView: ExpoView, UITabBarDelegate {
  let onSelectionChange = EventDispatcher()
  let onCompose = EventDispatcher()
  private let tabBar = WorkspaceTabBar()
  /// Stands in for `tabBar`, which stays laid out beneath it and still says where the row is.
  private var crowdedTabBar: UIVisualEffectView?
  private let composeButton = UIButton(type: .system)
  private lazy var tabBarTrailing = tabBar.trailingAnchor.constraint(equalTo: trailingAnchor)
  private var itemsByTab: [String: UITabBarItem] = [:]
  private let disabledPointerInteractions = NSHashTable<UIPointerInteraction>.weakObjects()
  var tabs = ["threads", "pullRequests", "issues", "usage", "settings"] {
    didSet { if tabs != oldValue { updateItems() } }
  }
  var selectedTab = "threads" { didSet { updateSelection() } }
  var tabLabels: [String: String] = [:] {
    didSet {
      itemsByTab.forEach { tab, item in item.accessibilityLabel = tabLabels[tab] }
      updateCrowdedTabBar()
    }
  }
  var selectedColor: UIColor = .systemBlue {
    didSet {
      tabBar.tintColor = selectedColor
      updateCrowdedTabBar()
    }
  }
  var compact = false {
    didSet {
      tabBarTrailing.constant = showsCompose ? (compact ? -64 : -74) : 0
      tabBar.setNeedsLayout()
    }
  }
  static let denseHeight: CGFloat = 44
  /// A bar shorter than UITabBar gets, as far from the sidebar's edges as its search field.
  var dense = false {
    didSet {
      setNeedsLayout()
      tabBar.setNeedsLayout()
    }
  }
  var showsCompose = false {
    didSet {
      composeButton.isHidden = !showsCompose
      tabBarTrailing.constant = showsCompose ? (compact ? -64 : -74) : 0
      setNeedsLayout()
      // JS moves this view's edge by the same amount, so the bar keeps its frame and won't lay
      // itself out; compose is placed only from that layout.
      tabBar.setNeedsLayout()
    }
  }
  var composeLabel = "" {
    didSet { composeButton.accessibilityLabel = composeLabel }
  }
  var appearance = "light" {
    didSet {
      overrideUserInterfaceStyle = appearance == "dark" ? .dark : .light
      updateCrowdedTabBar()
    }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    tabBar.itemPositioning = .fill
    // iPad's regular bar uses a compressed inline row even with fill positioning.
    // This floating sidebar control needs the same full-size items as a phone bar.
    if #available(iOS 17.0, *) {
      tabBar.traitOverrides.horizontalSizeClass = .compact
    }
    tabBar.delegate = self
    tabBar.translatesAutoresizingMaskIntoConstraints = false
    addSubview(tabBar)
    NSLayoutConstraint.activate([
      tabBar.leadingAnchor.constraint(equalTo: leadingAnchor),
      tabBarTrailing,
      tabBar.bottomAnchor.constraint(equalTo: bottomAnchor),
    ])
    // UIKit's floating row changes with window geometry. Follow its laid-out items
    // instead of estimating their position from a second set of safe-area updates.
    tabBar.onContentLayout = { [weak self] frame, crowded in
      guard let self, !drawsDense else { return }
      layoutCompose(alongside: frame)
      layoutCrowdedTabBar(over: crowded ? frame : nil)
    }
    tabBar.onAddPointerInteraction = { [weak self] interaction in
      guard let self, self.window == nil else { return }
      self.disablePointerInteraction(interaction)
    }
    composeButton.addAction(UIAction { [weak self] _ in self?.onCompose() }, for: .touchUpInside)
    composeButton.isHidden = true
    addSubview(composeButton)
    configureCompose()
    prepareItems()
    updateItems()
  }

  private var drawsDense: Bool {
    if #available(iOS 26.0, *) { return dense }
    return false
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    guard drawsDense else { return }
    let height = Self.denseHeight
    // The home indicator's inset and a small gap, which is also where the composer beside it ends.
    let row = CGRect(x: 16, y: bounds.maxY - 27 - height, width: bounds.width - 32, height: height)
    composeButton.frame = CGRect(x: row.maxX - height, y: row.minY, width: height, height: height)
    let tabs = showsCompose ? row.inset(by: UIEdgeInsets(top: 0, left: 0, bottom: 0, right: height + 8)) : row
    // `layoutCrowdedTabBar` takes the row inside the glass, in the tab bar's coordinates.
    layoutCrowdedTabBar(over: convert(tabs, to: tabBar).insetBy(dx: 4, dy: 4))
  }

  private func configureCompose() {
    var configuration: UIButton.Configuration
    if #available(iOS 26.0, *) {
      configuration = .glass()
    } else {
      configuration = .gray()
    }
    configuration.cornerStyle = .capsule
    configuration.baseForegroundColor = .label
    configuration.image = tabIcon(UIImage(systemName: "square.and.pencil"))
    // square.and.pencil sits about 1 pt below the center of its image; the tab symbols do not.
    configuration.contentInsets.bottom += 2
    composeButton.configuration = configuration
  }

  private func prepareItems() {
    let iconBundle = Bundle(for: Self.self).url(forResource: "T3NativeControlIcons", withExtension: "bundle").flatMap(Bundle.init(url:))
    let pullRequestIcon = UIImage(named: "pull-request", in: iconBundle, compatibleWith: nil)?.withRenderingMode(.alwaysTemplate)
    let issueIcon = UIImage(named: "issue", in: iconBundle, compatibleWith: nil)?.withRenderingMode(.alwaysTemplate)
    let symbols = [
      "threads": "text.bubble", "workflows": "point.3.connected.trianglepath.dotted",
      "usage": "chart.bar.xaxis", "settings": "gearshape",
    ]
    for tab in ["threads", "pullRequests", "issues", "workflows", "usage", "settings"] {
      let icon = tab == "pullRequests" ? pullRequestIcon : tab == "issues" ? issueIcon : UIImage(systemName: symbols[tab] ?? "circle")
      let item = UITabBarItem(title: nil, image: tabIcon(icon), tag: 0)
      item.accessibilityIdentifier = "workspace-tab-\(tab)"
      if tab == "threads" { item.selectedImage = tabIcon(UIImage(systemName: "text.bubble.fill")) }
      itemsByTab[tab] = item
    }
  }

  private func updateItems() {
    tabBar.items = tabs.enumerated().compactMap { index, tab in
      guard let item = itemsByTab[tab] else { return nil }
      item.tag = index
      return item
    }
    updateSelection()
  }

  private func layoutCompose(alongside frame: CGRect) {
    guard showsCompose, frame.height > 0 else { return }
    let row = convert(frame, from: tabBar)
    let size = row.height + 8
    composeButton.frame = CGRect(x: row.maxX + 16, y: row.midY - size / 2, width: size, height: size)
  }

  private func layoutCrowdedTabBar(over frame: CGRect?) {
    guard #available(iOS 26.0, *) else { return }
    if let frame {
      if crowdedTabBar == nil {
        let bar = CrowdedTabBar()
        bar.onSelect = { [weak self] index in
          guard let self, tabs.indices.contains(index) else { return }
          updateCrowdedTabBar(selected: index)
          onSelectionChange(["tab": tabs[index]])
        }
        bar.onReselect = { [weak self] index in
          guard let self, tabs.indices.contains(index), tabs[index] == selectedTab else { return }
          onSelectionChange(["tab": selectedTab])
        }
        crowdedTabBar = bar
        insertSubview(bar, belowSubview: composeButton)
        updateCrowdedTabBar()
      }
      // The glass reaches 4 points past the row, as the tab bar's own does.
      crowdedTabBar?.frame = convert(frame, from: tabBar).insetBy(dx: -4, dy: -4)
    }
    crowdedTabBar?.isHidden = frame == nil
    tabBar.alpha = frame == nil ? 1 : 0
  }

  private func updateCrowdedTabBar(selected: Int? = nil) {
    guard #available(iOS 26.0, *), let bar = crowdedTabBar as? CrowdedTabBar else { return }
    let selected = selected ?? tabs.firstIndex(of: selectedTab)
    // Segments don't tint their images by state.
    let label = UIColor.label.resolvedColor(with: UITraitCollection(userInterfaceStyle: appearance == "dark" ? .dark : .light))
    let images = tabs.enumerated().compactMap { index, tab -> UIImage? in
      guard let item = itemsByTab[tab] else { return nil }
      let image = (index == selected ? item.selectedImage ?? item.image : item.image)?
        .withTintColor(index == selected ? selectedColor : label, renderingMode: .alwaysOriginal)
      image?.accessibilityLabel = tabLabels[tab]
      return image
    }
    bar.show(images, selected: selected)
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    if showsCompose, let target = composeButton.hitTest(convert(point, to: composeButton), with: event) {
      return target
    }
    if let crowdedTabBar, !crowdedTabBar.isHidden {
      return crowdedTabBar.hitTest(convert(point, to: crowdedTabBar), with: event)
    }
    return tabBar.hitTest(convert(point, to: tabBar), with: event)
  }

  override func willMove(toWindow newWindow: UIWindow?) {
    // UIKit's floating UITabBar leaves its pointer interaction's hover driver active after the bar
    // leaves the window; the next hover update builds UIPreviewTarget(container: tabBar) and aborts.
    if newWindow == nil {
      disableTabBarPointerInteractions()
    }
    super.willMove(toWindow: newWindow)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      restorePointerInteractions()
    } else {
      disableTabBarPointerInteractions()
    }
    updateSelection()
  }

  private func disableTabBarPointerInteractions() {
    for case let interaction as UIPointerInteraction in tabBar.interactions {
      disablePointerInteraction(interaction)
    }
  }

  private func disablePointerInteraction(_ interaction: UIPointerInteraction) {
    guard interaction.isEnabled else { return }
    interaction.isEnabled = false
    disabledPointerInteractions.add(interaction)
  }

  private func restorePointerInteractions() {
    // Skip interactions UIKit removed or moved while the bar was detached.
    for interaction in disabledPointerInteractions.allObjects where interaction.view === tabBar {
      interaction.isEnabled = true
    }
    disabledPointerInteractions.removeAllObjects()
  }

  // Give symbols and bitmap assets the same image box; UIKit otherwise scales symbols independently.
  private func tabIcon(_ image: UIImage?) -> UIImage? {
    guard let image else { return nil }
    let canvas = CGSize(width: 28, height: 28)
    let scale = min(24 / image.size.width, 24 / image.size.height)
    let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
    return UIGraphicsImageRenderer(size: canvas).image { _ in
      image.draw(in: CGRect(x: (canvas.width - size.width) / 2, y: (canvas.height - size.height) / 2, width: size.width, height: size.height))
    }.withRenderingMode(.alwaysTemplate)
  }

  private func updateSelection() {
    updateCrowdedTabBar()
    guard let item = itemsByTab[selectedTab], tabBar.items?.contains(item) == true else { return }
    guard tabBar.selectedItem !== item else { return }
    tabBar.selectedItem = item
  }

  func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
    guard tabs.indices.contains(item.tag) else { return }
    onSelectionChange(["tab": tabs[item.tag]])
  }
}
