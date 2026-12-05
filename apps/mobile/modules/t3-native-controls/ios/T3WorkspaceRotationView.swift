import ExpoModulesCore
import UIKit

final class T3WorkspaceRotationView: ExpoView {
  var layoutWidth: Double = 0
  var layoutHeight: Double = 0
  var detailLeft: Double = 0

  private let controller = WorkspaceRotationController()

  override func didMoveToWindow() {
    super.didMoveToWindow()
    let parent = window?.rootViewController
    guard controller.parent !== parent else { return }
    controller.clearTransition()
    if controller.parent != nil {
      controller.willMove(toParent: nil)
      controller.view.removeFromSuperview()
      controller.removeFromParent()
    }
    guard let parent else { return }
    parent.addChild(controller)
    controller.detail = self
    controller.view.frame = .zero
    controller.view.isUserInteractionEnabled = false
    parent.view.addSubview(controller.view)
    controller.didMove(toParent: parent)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    controller.checkAfterMount()
  }

  func didUpdateLayoutProps() {
    controller.checkAfterMount()
  }
}

private final class WorkspaceRotationController: UIViewController {
  private final class Transition {
    let cover: UIView
    let destination: CGSize

    init(cover: UIView, destination: CGSize) {
      self.cover = cover
      self.destination = destination
    }
  }

  weak var detail: T3WorkspaceRotationView?
  private var transition: Transition?

  override func viewWillTransition(
    to size: CGSize,
    with coordinator: UIViewControllerTransitionCoordinator
  ) {
    super.viewWillTransition(to: size, with: coordinator)
    guard let detail, let window = detail.window, detail.layoutWidth > 0, detail.layoutHeight > 0 else { return }
    let changesAspect = (detail.layoutWidth > detail.layoutHeight) != (size.width > size.height)
    guard changesAspect || transition != nil else { return }
    guard transition?.destination != size else { return }
    guard let cover = transition?.cover ?? makeCover(in: window) else { return }
    let next = Transition(cover: cover, destination: size)
    transition = next
    if !coordinator.animate(alongsideTransition: nil, completion: { [weak self, weak next] context in
      guard let self, let next, self.transition === next else { return }
      if context.isCancelled {
        self.clearTransition()
      } else {
        self.checkAfterMount()
      }
    }) {
      checkAfterMount()
    }
  }

  private func makeCover(in window: UIWindow) -> UIView? {
    guard let snapshot = window.snapshotView(afterScreenUpdates: false) else { return nil }
    let cover = UIView(frame: window.bounds)
    cover.backgroundColor = detail?.superview?.backgroundColor ?? .systemBackground
    cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    cover.clipsToBounds = true
    cover.isUserInteractionEnabled = false
    cover.accessibilityElementsHidden = true
    snapshot.frame = cover.bounds
    snapshot.autoresizingMask = [.flexibleLeftMargin, .flexibleTopMargin]
    cover.addSubview(snapshot)
    window.addSubview(cover)
    return cover
  }

  func checkAfterMount() {
    guard let current = transition else { return }
    // Fabric applies props and view frames separately within the same main-thread mount.
    DispatchQueue.main.async { [weak self, weak current] in
      guard let self, let current, self.transition === current,
        let detail = self.detail, let window = detail.window
      else { return }
      let destination = current.destination
      let frame = detail.convert(detail.bounds, to: window)
      guard abs(window.bounds.width - destination.width) < 1,
        abs(window.bounds.height - destination.height) < 1,
        abs(detail.layoutWidth - destination.width) < 1,
        abs(detail.layoutHeight - destination.height) < 1,
        abs(frame.height - destination.height) < 1,
        abs(frame.minX - detail.detailLeft) < 1,
        frame.width > 0
      else { return }
      self.clearTransition()
    }
  }

  func clearTransition() {
    transition?.cover.removeFromSuperview()
    transition = nil
  }
}
