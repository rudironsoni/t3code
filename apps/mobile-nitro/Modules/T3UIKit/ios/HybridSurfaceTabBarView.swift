internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridSurfaceTabBarView: HybridSurfaceTabBarViewSpec {
  typealias AllowedChildrenType = Never

  let view = SurfaceTabBarHostView()
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  var ids: [String] = [] { didSet { if ids != oldValue { itemsDirty = true } } }
  var symbols: [String] = [] { didSet { if symbols != oldValue { itemsDirty = true } } }
  var labels: [String] = [] { didSet { if labels != oldValue { itemsDirty = true } } }
  var badges: [Double] = [] { didSet { if badges != oldValue { itemsDirty = true } } }
  var selectedId: String = "" { didSet { if selectedId != oldValue { selectionDirty = true } } }
  var selectedColor: String = "" { didSet { if selectedColor != oldValue { colorDirty = true } } }
  var appearance: String = "light" {
    didSet { view.overrideUserInterfaceStyle = appearance == "dark" ? .dark : .light }
  }

  private var itemsDirty = false
  private var selectionDirty = false
  private var colorDirty = false

  func setOnSelect(listener: (any Callback<(String), Void>)?) throws {
    view.onSelect = listener
  }

  func afterUpdate() {
    if colorDirty {
      colorDirty = false
      view.tabBar.tintColor = cssColor(selectedColor)
    }
    if itemsDirty {
      itemsDirty = false
      selectionDirty = false
      view.applyItems(ids: ids, symbols: symbols, labels: labels, badges: badges, selectedId: selectedId)
    } else if selectionDirty {
      selectionDirty = false
      view.applySelection(selectedId)
    }
  }
}

final class SurfaceTabBarHostView: UIView, UITabBarDelegate {
  let tabBar = UITabBar()
  var onSelect: (any Callback<(String), Void>)?
  private var ids: [String] = []
  private var itemsById: [String: UITabBarItem] = [:]
  private var selectedId = ""
  private var reconcileToken = 0

  override init(frame: CGRect) {
    super.init(frame: frame)
    tabBar.itemPositioning = .fill
    if #available(iOS 17.0, *) {
      tabBar.traitOverrides.horizontalSizeClass = .compact
      // At compact height the glass shrinks inside the same frame, and a bar that mounted before a
      // rotation can keep either look; one size class gives one glass to lay the composer against.
      tabBar.traitOverrides.verticalSizeClass = .regular
    }
    tabBar.delegate = self
    addSubview(tabBar)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override var safeAreaInsets: UIEdgeInsets { .zero }

  // UIKit's bar has one height; lay it out at that height and scale it to the frame.
  override func layoutSubviews() {
    super.layoutSubviews()
    guard bounds.width > 0, bounds.height > 0 else { return }
    tabBar.transform = .identity
    let natural = max(tabBar.sizeThatFits(CGSize(width: bounds.width, height: .greatestFiniteMagnitude)).height, 1)
    let scale = bounds.height / natural
    tabBar.bounds = CGRect(x: 0, y: 0, width: bounds.width / scale, height: natural)
    tabBar.center = CGPoint(x: bounds.midX, y: bounds.midY)
    tabBar.transform = CGAffineTransform(scaleX: scale, y: scale)
  }

  func applyItems(ids: [String], symbols: [String], labels: [String], badges: [Double], selectedId: String) {
    var next: [String: UITabBarItem] = [:]
    var barItems: [UITabBarItem] = []
    for (index, id) in ids.enumerated() {
      let item = itemsById[id]
        ?? UITabBarItem(title: nil, image: tabIcon(symbols.indices.contains(index) ? Self.icon(named: symbols[index]) : nil), tag: index)
      item.tag = index
      item.accessibilityLabel = labels.indices.contains(index) ? labels[index] : nil
      let badge = badges.indices.contains(index) ? Int(badges[index]) : 0
      item.badgeValue = badge > 0 ? (badge > 99 ? "99+" : String(badge)) : nil
      next[id] = item
      barItems.append(item)
    }
    self.ids = ids
    itemsById = next
    if tabBar.items?.elementsEqual(barItems, by: ===) != true {
      tabBar.items = barItems
    }
    // A badge update between a tap and JS's answer must not undo the tap.
    if selectedId != self.selectedId || tabBar.selectedItem.map({ item in barItems.contains { $0 === item } }) != true {
      applySelection(selectedId)
    }
    setNeedsLayout()
  }

  func applySelection(_ id: String) {
    selectedId = id
    reconcileToken += 1
    guard let item = itemsById[id], tabBar.selectedItem !== item else { return }
    tabBar.selectedItem = item
  }

  // SF Symbols' own pull arrow is not the pull request icon the lists and panel tabs show.
  private static let pullRequest: UIImage? = {
    let svg = """
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" \
      stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">\
      <path d="M4 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M4 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/>\
      <path d="M16 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M6 8l0 8"/>\
      <path d="M11 6h5a2 2 0 0 1 2 2v8"/><path d="M14 9l-3 -3l3 -3"/></svg>
      """
    return (try? SvgRasterizer.png(Data(svg.utf8), pixelSize: 96)).flatMap { UIImage(data: $0, scale: 4) }
  }()

  private static func icon(named name: String) -> UIImage? {
    name == "arrow.triangle.pull" ? pullRequest : UIImage(systemName: name)
  }

  // Same image box for every icon; UIKit otherwise sizes symbols independently.
  private func tabIcon(_ image: UIImage?) -> UIImage? {
    guard let image else { return nil }
    let canvas = CGSize(width: 28, height: 28)
    let scale = min(24 / image.size.width, 24 / image.size.height)
    let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
    return UIGraphicsImageRenderer(size: canvas).image { _ in
      image.draw(in: CGRect(x: (canvas.width - size.width) / 2, y: (canvas.height - size.height) / 2, width: size.width, height: size.height))
    }.withRenderingMode(.alwaysTemplate)
  }

  func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
    guard ids.indices.contains(item.tag) else { return }
    let id = ids[item.tag]
    reconcileSoon()
    onSelect?.callAndForget(id)
  }

  // A tap only asks JS to switch. A bar whose `selectedId` never follows (one left mounted under
  // another tab, so hidden meanwhile) would keep showing the tap, so it falls back to the prop.
  // A new prop or a newer tap cancels the fallback, so a bar that does follow never flips back.
  private func reconcileSoon() {
    reconcileToken += 1
    let token = reconcileToken
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
      guard let self, self.reconcileToken == token, let item = self.itemsById[self.selectedId], self.tabBar.selectedItem !== item else { return }
      self.tabBar.selectedItem = item
    }
  }
}
