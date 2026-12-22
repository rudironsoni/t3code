import ObjectiveC
import UIKit

/// iPhones held sideways report the camera cutout's inset on both sides, so the side without it
/// wastes a strip as wide as the cutout. That side keeps only a margin clear of the display's
/// rounded corners. It is set on every top-level view controller of ours (the window's root and
/// each one presented over it), so UIKit bars and every screen's safe area follow from here.
/// Neither app owns its root controller's class, and UIKit has no app-wide presentation hook, so
/// the root and presented controllers are reached through viewWillLayoutSubviews.
/// Shared by apps/mobile and apps/mobile-nitro (symlinked into T3Platform).
public enum T3CutoutSideInsets {
  private static let cornerMargin: CGFloat = 20
  private static var installed = false
  private static var sceneObservations: [ObjectIdentifier: NSKeyValueObservation] = [:]
  private static var appliedKey: UInt8 = 0

  public static func install() {
    guard !installed, UIDevice.current.userInterfaceIdiom == .phone,
      let original = class_getInstanceMethod(
        UIViewController.self, #selector(UIViewController.viewWillLayoutSubviews)),
      let replacement = class_getInstanceMethod(
        UIViewController.self, #selector(UIViewController.t3CutoutViewWillLayoutSubviews))
    else { return }
    installed = true
    method_exchangeImplementations(original, replacement)
  }

  fileprivate static func apply(to controller: UIViewController) {
    guard controller.parent == nil, let view = controller.viewIfLoaded,
      let window = view.window, window.windowLevel == .normal,
      let scene = window.windowScene,
      window.rootViewController === controller || controller.presentingViewController != nil
    else { return }
    observe(scene)
    let applied = (objc_getAssociatedObject(controller, &appliedKey) as? NSValue)?.uiEdgeInsetsValue
      ?? .zero
    var next = UIEdgeInsets.zero
    let insets = window.safeAreaInsets
    // Phones without a cutout report no side inset; one with a cutout reports it on both sides.
    if insets.left > cornerMargin, insets.left == insets.right,
      // Alerts and popovers sit inside the window; only a controller spanning it touches the sides.
      view.convert(view.bounds, to: window).width >= window.bounds.width,
      isOurs(controller)
    {
      // The cutout is at the device's top: on the left in landscapeRight, on the right in landscapeLeft.
      switch scene.interfaceOrientation {
      case .landscapeRight: next.right = cornerMargin - insets.right
      case .landscapeLeft: next.left = cornerMargin - insets.left
      default: break
      }
    }
    guard next != applied else { return }
    // Added to what anything else asked for, so their insets survive ours changing.
    var additional = controller.additionalSafeAreaInsets
    additional.left += next.left - applied.left
    additional.right += next.right - applied.right
    objc_setAssociatedObject(
      controller, &appliedKey, NSValue(uiEdgeInsets: next), .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    controller.additionalSafeAreaInsets = additional
  }

  /// System controllers (share sheet, pickers, Safari, video) lay out their own sides; leave them.
  private static func isOurs(_ controller: UIViewController) -> Bool {
    if Bundle(for: type(of: controller)).bundlePath.hasPrefix(Bundle.main.bundlePath) { return true }
    guard controller is UINavigationController || controller is UITabBarController
      || controller is UISplitViewController,
      let first = controller.children.first
    else { return false }
    return isOurs(first)
  }

  /// Turning between the two landscape sides keeps the window's size and insets, so nothing lays
  /// out again on its own; the scene's geometry is what changes.
  private static func observe(_ scene: UIWindowScene) {
    let key = ObjectIdentifier(scene)
    guard sceneObservations[key] == nil else { return }
    sceneObservations[key] = scene.observe(\.effectiveGeometry) { scene, _ in
      for window in scene.windows where window.windowLevel == .normal {
        var controller = window.rootViewController
        while let current = controller {
          current.viewIfLoaded?.setNeedsLayout()
          controller = current.presentedViewController
        }
      }
    }
  }
}

extension UIViewController {
  /// Swapped with viewWillLayoutSubviews by T3CutoutSideInsets.install(), so this calls the original.
  @objc fileprivate func t3CutoutViewWillLayoutSubviews() {
    t3CutoutViewWillLayoutSubviews()
    T3CutoutSideInsets.apply(to: self)
  }
}
