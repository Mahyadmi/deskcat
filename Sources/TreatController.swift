import AppKit
import QuartzCore

/// A little fish that drops from the cursor, bounces, and waits for the cat to eat it.
@MainActor
final class TreatController: NSObject {
    var onLanded: ((CGPoint) -> Void)?
    var onExpired: (() -> Void)?

    private var panel: NSPanel?
    private var timer: Timer?
    private var expiry: Timer?
    private var x: CGFloat = 0
    private var y: CGFloat = 0
    private var vy: CGFloat = 0
    private var groundY: CGFloat = 0
    private var last = CACurrentMediaTime()
    private let size: CGFloat = 52

    var isActive: Bool { panel != nil }

    func drop(at mouse: CGPoint) {
        remove(animated: false)
        let screen = NSScreen.screens.first { $0.frame.contains(mouse) } ?? NSScreen.main
        let vf = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        x = min(max(mouse.x, vf.minX + 80), vf.maxX - 80)
        y = min(mouse.y, vf.maxY - size)
        groundY = max(vf.minY + 6, min(y - 150, vf.maxY - 300))
        vy = 0

        let p = NSPanel(contentRect: NSRect(x: 0, y: 0, width: size, height: size),
                        styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        p.isOpaque = false
        p.backgroundColor = .clear
        p.hasShadow = false
        p.ignoresMouseEvents = true
        p.level = .floating
        p.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
        p.isReleasedWhenClosed = false
        let iv = NSImageView(frame: NSRect(x: 0, y: 0, width: size, height: size))
        iv.imageScaling = .scaleProportionallyUpOrDown
        iv.image = Bundle.main.image(forResource: "fish") ?? NSImage(systemSymbolName: "fish.fill", accessibilityDescription: "Treat")
        p.contentView = iv
        panel = p
        place()
        p.orderFrontRegardless()

        last = CACurrentMediaTime()
        let t = Timer(timeInterval: 1.0 / 60.0, target: self, selector: #selector(step), userInfo: nil, repeats: true)
        RunLoop.main.add(t, forMode: .common)
        timer = t
        expiry = Timer.scheduledTimer(withTimeInterval: 40, repeats: false) { [weak self] _ in
            Task { @MainActor in
                self?.remove(animated: true)
                self?.onExpired?()
            }
        }
    }

    private func place() {
        panel?.setFrameOrigin(NSPoint(x: x - size / 2, y: y - 6))
    }

    @objc private func step() {
        let now = CACurrentMediaTime()
        let dt = CGFloat(min(0.05, now - last))
        last = now
        vy -= 2400 * dt
        y += vy * dt
        if y <= groundY {
            y = groundY
            if abs(vy) < 160 {
                timer?.invalidate()
                timer = nil
                place()
                onLanded?(CGPoint(x: x, y: groundY))
                return
            }
            vy = -vy * 0.38
        }
        place()
    }

    func eaten() { remove(animated: true) }

    @objc private func hidePanel(_ p: NSPanel) { p.orderOut(nil) }

    func remove(animated: Bool) {
        timer?.invalidate(); timer = nil
        expiry?.invalidate(); expiry = nil
        guard let p = panel else { return }
        panel = nil
        if animated {
            NSAnimationContext.beginGrouping()
            NSAnimationContext.current.duration = 0.35
            p.animator().alphaValue = 0
            NSAnimationContext.endGrouping()
            perform(#selector(hidePanel(_:)), with: p, afterDelay: 0.4)
        } else {
            p.orderOut(nil)
        }
    }
}
