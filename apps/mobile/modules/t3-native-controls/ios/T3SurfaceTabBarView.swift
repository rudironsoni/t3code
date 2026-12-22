import ExpoModulesCore
import UIKit

/// A thread's surface tabs as a system tab bar, so they get the same glass and slide-to-select
/// lens as the workspace tabs, scaled down to the dock's size.
final class T3SurfaceTabBarView: ExpoView, UITabBarDelegate {
  let onSelectTab = EventDispatcher()
  private let tabBar = UITabBar()
  private var itemsById: [String: UITabBarItem] = [:]
  private var ids: [String] = []

  /// `[{ id, symbol?, asset?, label, badge?, disabled? }]`
  var items: [[String: Any]] = [] { didSet { updateItems() } }
  var selectedTab = "" {
    didSet {
      reconcileToken += 1
      updateSelection()
    }
  }
  private var reconcileToken = 0
  /// Tabs that open somewhere else, so the bar never stays on them.
  var momentaryTabs: Set<String> = []
  var selectedColor: UIColor = .systemBlue { didSet { tabBar.tintColor = selectedColor } }
  var appearance = "light" {
    didSet { overrideUserInterfaceStyle = appearance == "dark" ? .dark : .light }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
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

  // UIKit's bar has one height; lay it out at that height and scale it to the view's.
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

  override var safeAreaInsets: UIEdgeInsets { .zero }

  private func updateItems() {
    let bundle = Bundle(for: Self.self).url(forResource: "T3NativeControlIcons", withExtension: "bundle").flatMap(Bundle.init(url:))
    var next: [String: UITabBarItem] = [:]
    var order: [String] = []
    var barItems: [UITabBarItem] = []
    for (index, entry) in items.enumerated() {
      guard let id = entry["id"] as? String else { continue }
      let image: UIImage? = (entry["asset"] as? String).flatMap {
        UIImage(named: $0, in: bundle, compatibleWith: nil)
      } ?? (entry["symbol"] as? String).flatMap { UIImage(systemName: $0) }
      let item = itemsById[id] ?? UITabBarItem(title: nil, image: tabIcon(image), tag: index)
      item.tag = index
      item.accessibilityLabel = entry["label"] as? String
      item.accessibilityIdentifier = "thread-surface-tab-\(id)"
      let badge = (entry["badge"] as? NSNumber)?.intValue ?? 0
      item.badgeValue = badge > 0 ? (badge > 99 ? "99+" : String(badge)) : nil
      item.isEnabled = (entry["disabled"] as? Bool) != true
      next[id] = item
      order.append(id)
      barItems.append(item)
    }
    itemsById = next
    ids = order
    if tabBar.items?.elementsEqual(barItems, by: ===) != true {
      tabBar.items = barItems
    }
    // A badge update between a tap and JS's answer must not undo the tap; `selectedTab` does that.
    if tabBar.selectedItem.map({ item in barItems.contains { $0 === item } }) != true {
      updateSelection()
    }
    setNeedsLayout()
  }

  private func updateSelection() {
    guard let item = itemsById[selectedTab], tabBar.selectedItem !== item else { return }
    tabBar.selectedItem = item
  }

  // Same image box for every icon; UIKit otherwise sizes symbols and bitmaps differently.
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
    // Sliding the lens can still land on a dimmed tab; the bar goes back to the open one.
    guard item.isEnabled else {
      tabBar.selectedItem = itemsById[selectedTab]
      return
    }
    let id = ids[item.tag]
    if momentaryTabs.contains(id), let current = itemsById[selectedTab] {
      tabBar.selectedItem = current
    } else {
      reconcileSoon()
    }
    onSelectTab(["id": id])
  }

  // A tap only asks JS to switch. A bar whose `selectedTab` never follows (one left mounted under
  // another tab, so hidden meanwhile) would keep showing the tap, so it falls back to the prop.
  // A new prop or a newer tap cancels the fallback, so a bar that does follow never flips back.
  private func reconcileSoon() {
    reconcileToken += 1
    let token = reconcileToken
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
      guard let self, self.reconcileToken == token else { return }
      self.updateSelection()
    }
  }
}
