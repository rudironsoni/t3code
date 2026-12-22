import ExpoModulesCore
import UIKit

/// Reports geometry in the observing view's coordinate space, including system
/// reservations that safe-area rectangles cannot represent, such as the fold.
final class T3LayoutMetricsView: ExpoView {
  let onMetricsChange = EventDispatcher()
  private var lastMetrics: NSDictionary?
  private var hasHinge: Bool? = false
  private let windowObserver = PhoneWindowGeometryController()

  var observesPhoneWindow = false {
    didSet { updateWindowObserver() }
  }

  /// Phone metrics come from the window, which UIKit resizes before React's views during rotation.
  private var usesWindowGeometry: Bool {
    observesPhoneWindow && UIDevice.current.userInterfaceIdiom == .phone
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    registerForTraitChanges([UITraitHorizontalSizeClass.self, UITraitVerticalSizeClass.self]) { (view: T3LayoutMetricsView, _: UITraitCollection) in
      view.publishMetrics()
    }
    // The hinge and vertical-bar APIs ship in the iOS 27.1 SDK, whose UIKit is 9127.0.85.
    // Xcode 27.0 has Swift 6.4 but the 27.0 SDK (UIKit 9127.0.84), so gate on the SDK.
    #if canImport(UIKit, _version: 9127.0.85)
    if #available(iOS 27.1, *) {
      hasHinge = nil
      addInteraction(UIHingeInteraction { [weak self] _, update in
        guard let self, self.window != nil else { return }
        // Capability survives temporary detachment and does not follow the hinge angle. Phones
        // without a hinge can still get an update after a presentation, with an unknown status.
        let hingeReported = update.hinge.map { $0.status != .unknown } ?? false
        let hasHinge = self.hasHinge == true || hingeReported
        guard self.hasHinge != hasHinge else { return }
        self.hasHinge = hasHinge
        self.updateWindowObserver()
        self.publishMetrics()
      })
      registerForTraitChanges(UITraitCollection.systemTraitsAffectingVerticalBarEdge) { (view: T3LayoutMetricsView, _: UITraitCollection) in
        view.publishMetrics()
      }
    }
    #endif
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    lastMetrics = nil
    assumeNoHingeIfSilent()
    updateWindowObserver()
    publishMetrics()
  }

  private func updateWindowObserver() {
    let parent = usesWindowGeometry ? window?.rootViewController : nil
    guard windowObserver.parent !== parent else { return }
    if windowObserver.parent != nil {
      windowObserver.willMove(toParent: nil)
      windowObserver.view.removeFromSuperview()
      windowObserver.removeFromParent()
    }
    guard let parent else { return }
    parent.addChild(windowObserver)
    windowObserver.geometryChanged = { [weak self] in self?.publishMetrics() }
    windowObserver.view.frame = .zero
    windowObserver.view.isUserInteractionEnabled = false
    parent.view.addSubview(windowObserver.view)
    windowObserver.didMove(toParent: parent)
  }

  /// UIKit only sends hinge updates on devices that have a hinge. Without this,
  /// an ordinary iPhone never publishes and the navigator never attaches.
  private func assumeNoHingeIfSilent() {
    guard window != nil, hasHinge == nil else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
      guard let self, self.window != nil, self.hasHinge == nil else { return }
      self.hasHinge = false
      self.updateWindowObserver()
      self.publishMetrics()
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    publishMetrics()
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    publishMetrics()
  }

  private func publishMetrics() {
    guard let window, let hasHinge else { return }
    let source: UIView = usesWindowGeometry ? window : self
    let frame = source.bounds
    // The window's own insets miss what T3CutoutSideInsets trims; its root view spans it and has them.
    let insets =
      usesWindowGeometry
      ? (window.rootViewController?.viewIfLoaded?.safeAreaInsets ?? window.safeAreaInsets)
      : safeAreaInsets
    guard frame.width > 0, frame.height > 0 else { return }
    var verticalBarEdge = "none"
    var regions: [[String: Any]] = []
    var bottomBarInset: CGFloat?
    #if canImport(UIKit, _version: 9127.0.85)
    if #available(iOS 27.1, *) {
      let rtl = source.effectiveUserInterfaceLayoutDirection == .rightToLeft
      switch source.traitCollection.verticalBarEdge {
      case .leading: verticalBarEdge = rtl ? "right" : "left"
      case .trailing: verticalBarEdge = rtl ? "left" : "right"
      default: break
      }
      // Where UIKit floats a bar as tall as the app's bottom controls, level with its tab bar.
      bottomBarInset = source.edgeInsets(for: .bar(onEdge: UIRectEdge.bottom, extent: 48)).bottom
      for kind in [UIView.ReservedRegion.Kind.division, .occlusion] {
        for region in source.reservedRegions(kind: kind) where region.isActive {
          let frame = region.frame.intersection(source.bounds)
          guard !frame.isNull, !frame.isEmpty else { continue }
          regions.append([
            "kind": kind == .division ? "division" : "occlusion",
            "x": frame.minX, "y": frame.minY,
            "width": frame.width, "height": frame.height,
          ])
        }
      }
    }
    #endif
    var metrics: [String: Any] = [
      "width": frame.width, "height": frame.height,
      "hasHinge": hasHinge,
      "horizontalSizeClass": source.traitCollection.horizontalSizeClass == .regular ? "regular" : "compact",
      "verticalBarEdge": verticalBarEdge,
      "safeArea": [
        "top": insets.top, "bottom": insets.bottom,
        "left": insets.left, "right": insets.right,
      ],
      "reservedRegions": regions,
    ]
    metrics["bottomBarInset"] = bottomBarInset
    let next = metrics as NSDictionary
    guard lastMetrics?.isEqual(next) != true else { return }
    lastMetrics = next
    onMetricsChange(metrics)
  }
}

private final class PhoneWindowGeometryController: UIViewController {
  var geometryChanged: (() -> Void)?

  override func viewWillTransition(
    to size: CGSize,
    with coordinator: UIViewControllerTransitionCoordinator
  ) {
    super.viewWillTransition(to: size, with: coordinator)
    coordinator.animate(alongsideTransition: { [weak self] _ in
      self?.geometryChanged?()
    }, completion: { [weak self] _ in
      self?.geometryChanged?()
    })
  }
}
