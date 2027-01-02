// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import AppKit
import CoreGraphics
import Darwin

enum Pose: String, Decodable, CaseIterable {
    case off, connecting, armed, listening, thinking, speaking, muted, error
}

enum Command: String {
    case primary, hangup, hide
}

struct Frame: Decodable {
    let state: Pose
    let label, action, hangup: String
    let active, enabled, dark: Bool
    let anchorX, anchorY: CGFloat?

    static func parse(_ line: String) -> Frame? {
        guard line.utf8.count <= 4096,
              let value = try? JSONDecoder().decode(Frame.self, from: Data(line.utf8)),
              [value.label, value.action, value.hangup].allSatisfy({
                  $0.utf16.count <= 96 && $0.rangeOfCharacter(from: .controlCharacters) == nil
              }) else { return nil }
        return value
    }

    var anchor: CGPoint {
        let x = anchorX ?? 0.5, y = anchorY ?? 0
        return CGPoint(x: (0...1).contains(x) ? x : 0.5, y: (0...1).contains(y) ? y : 0)
    }

    func permits(_ command: Command) -> Bool {
        switch command {
        case .primary: return enabled
        case .hangup: return active
        case .hide: return true
        }
    }
}

let robotSize = CGSize(width: 224, height: 58)

func fit(_ pos: CGPoint, in area: CGRect) -> CGPoint {
    CGPoint(x: max(area.minX, min(pos.x, area.maxX - robotSize.width)),
            y: max(area.minY, min(pos.y, area.maxY - robotSize.height)))
}

// Only inspect the launching process chain. Starting via the system Swift
// driver can add a swift-frontend process between the helper and Node.
func desktopAncestors() -> Set<pid_t> {
    var pid = getppid()
    var result = Set<pid_t>()
    for _ in 0..<9 {
        guard pid > 1 else { break }
        var info = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, pid]
        guard sysctl(&mib, 4, &info, &size, nil, 0) == 0, size > 0 else { break }
        let name = withUnsafeBytes(of: &info.kp_proc.p_comm) {
            String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self).lowercased()
        }
        if name.hasPrefix("deepseek harne") || name.hasPrefix("electron") {
            result.insert(pid)
        } else if !name.hasPrefix("swift") && name != "node" && name != "xcrun" {
            break
        }
        pid = info.kp_eproc.e_ppid
    }
    return result
}

// Quartz reports points from the top of the primary display. Read only
// PID, layer and geometry. No title, accessibility access or image capture.
func desktopBounds(_ owners: Set<pid_t>, top: CGFloat) -> CGRect? {
    guard !owners.isEmpty,
          let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                   kCGNullWindowID) as? [[String: Any]] else { return nil }
    for row in windows {
        guard let pid = row[kCGWindowOwnerPID as String] as? NSNumber, owners.contains(pid.int32Value),
              (row[kCGWindowLayer as String] as? NSNumber)?.intValue == 0,
              let box = row[kCGWindowBounds as String] as? [String: NSNumber],
              let x = box["X"], let y = box["Y"], let w = box["Width"], let h = box["Height"],
              w.intValue >= 360, h.intValue >= 240 else { continue }
        return CGRect(x: CGFloat(x.doubleValue), y: top - CGFloat(y.doubleValue + h.doubleValue),
                      width: CGFloat(w.doubleValue), height: CGFloat(h.doubleValue))
    }
    return nil
}

func sendLine(_ text: String) {
    print(text)
    fflush(stdout)
}

final class PetPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

final class RobotView: NSView {
    private let owners = desktopAncestors()
    private var data: Frame?
    private var lastHost: CGRect?
    private var manual = false
    private var hiddenByUser = false
    private var press: (point: CGPoint, origin: CGPoint, target: Command, phase: Pose)?
    private var dragged = false
    private var motion: Timer?
    // AppKit borrows tooltip owners for the lifetime of each tracking rect.
    private var tipOwners = [NSString]()
    private let endRect = CGRect(x: 162, y: 14, width: 30, height: 30)
    private let closeRect = CGRect(x: 195, y: 15, width: 26, height: 28)
    private let hideText: String = {
        let language = String((Locale.preferredLanguages.first ?? "en").prefix(2))
        return ["zh": "隐藏机器人", "ja": "非表示", "ko": "숨기기",
                "es": "Ocultar", "ru": "Скрыть", "fr": "Masquer", "de": "Ausblenden", "pt": "Ocultar"][language] ?? "Hide"
    }()

    override var isFlipped: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    private func color(_ rgb: Int, _ alpha: CGFloat = 1) -> NSColor {
        NSColor(srgbRed: CGFloat(rgb >> 16 & 255) / 255, green: CGFloat(rgb >> 8 & 255) / 255,
                blue: CGFloat(rgb & 255) / 255, alpha: alpha)
    }
    private func pill(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ r: CGFloat, _ fill: NSColor) {
        fill.setFill()
        NSBezierPath(roundedRect: CGRect(x: x, y: y, width: w, height: h), xRadius: r, yRadius: r).fill()
    }
    private func dot(_ x: CGFloat, _ y: CGFloat, _ radius: CGFloat, _ fill: NSColor) {
        fill.setFill()
        NSBezierPath(ovalIn: CGRect(x: x - radius, y: y - radius, width: radius*2, height: radius*2)).fill()
    }
    private func line(_ x: CGFloat, _ y: CGFloat, _ x2: CGFloat, _ y2: CGFloat,
                      _ width: CGFloat, _ ink: NSColor, curve: CGFloat = 0) {
        let path = NSBezierPath()
        path.move(to: CGPoint(x: x, y: y))
        let end = CGPoint(x: x2, y: y2)
        if curve == 0 {
            path.line(to: end)
        } else {
            path.curve(to: end, controlPoint1: CGPoint(x: x, y: y + curve),
                       controlPoint2: CGPoint(x: x2, y: y2 + curve))
        }
        path.lineCapStyle = .round
        path.lineWidth = width
        ink.setStroke()
        path.stroke()
    }
    private func label(_ text: String, _ rect: CGRect, _ font: NSFont, _ ink: NSColor) {
        let style = NSMutableParagraphStyle()
        style.lineBreakMode = .byTruncatingTail
        (text as NSString).draw(in: rect, withAttributes: [.font: font, .foregroundColor: ink, .paragraphStyle: style])
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let f = data else { return }
        let asleep = f.state == .armed || f.state == .off || f.state == .muted
        let busy = f.state == .thinking || f.state == .connecting
        let speaking = f.state == .speaking
        let t: CGFloat = motion == nil ? 0 : CGFloat(ProcessInfo.processInfo.systemUptime)
        let colors: (Int, Int, Int)
        switch f.state {
        case .off, .muted: colors = (0x657791, 0xa8b8ce, 0x9cefff)
        case .armed: colors = (0x6552d1, 0xb7a5ff, 0xaebfff)
        case .connecting, .thinking: colors = (0xa4640d, 0xffc260, 0xffcb65)
        case .listening: colors = (0x00836d, 0x4edfb9, 0x59f4ce)
        case .speaking: colors = (0x205ed2, 0x84bfff, 0x76eaff)
        case .error: colors = (0xc5314b, 0xff91a4, 0xff95a8)
        }
        let accent = color(f.dark ? colors.1 : colors.0), lit = color(colors.2)
        pill(0, 0, 224, 58, 18, color(f.dark ? 0x47484d : 0xdee1e7))
        pill(1, 1, 222, 56, 17, color(f.dark ? 0x292a2e : 0xffffff))
        pill(18, 48, 32, 3, 1.5, color(0x4774dd, 0.18))
        line(34, 10, 34, 16, 3, color(0x4375dd))
        dot(34, 9, 4, accent.withAlphaComponent(0.8 + 0.2 * sin(t * 4)))
        dot(33, 8, 1.2, .white)
        pill(7, 23, 54, 16, 7, color(0x2455ba))
        pill(8, 24, 52, 14, 6, color(0x68a8ff))
        for x: CGFloat in [11,57] { line(x, 28, x, 35, 2.5, lit) }
        pill(13, 13, 42, 34, 13, color(0x3864d1))
        pill(14.5, 14.5, 39, 31, 12, color(0xc5dcff))
        pill(15, 15, 38, 28, 11, color(0xf3f9ff))
        pill(17, 18, 34, 24, 10, color(0x89b4ff))
        pill(17.5, 19, 33, 22, 9, color(0x112653))
        line(25, 22, 42, 22, 1.3, color(0x405e9c))
        if busy {
            for i in 0..<3 {
                let wave = sin(t * 8 - CGFloat(i) * 1.5)
                dot(26 + CGFloat(i)*8, 30 + wave, 2.3, (i == 1 ? lit : color(0xa7e4ff)).withAlphaComponent(0.7 + wave*0.3))
            }
        } else if asleep {
            for x: CGFloat in [26,42] { line(x-3, 29, x+3, 29, 2.2, lit, curve: 2.4) }
            line(33, 35, 35, 35, 1.8, lit)
        } else {
            for x: CGFloat in [26,42] {
                line(x, 26, x, 30, 4.4, lit)
                dot(x-0.5, 26, 1, .white)
            }
            for x: CGFloat in [23,45] { line(x-1, 34, x+1, 34, 2, color(0xff9dad)) }
            if speaking {
                for i in -2...2 {
                    let x = 34 + CGFloat(i)*2.4
                    let r = (3.6 - CGFloat(abs(i))) * (0.7 + 0.3 * sin(t*15 + CGFloat(i)))
                    line(x, 33-r, x, 33+r, 1.6, lit)
                }
            } else {
                line(31, 34, 37, 34, 2, lit, curve: 3)
            }
        }
        let width: CGFloat = f.active ? 88 : 122
        label(f.label, CGRect(x: 68, y: 10, width: width, height: 18),
              .systemFont(ofSize: 13, weight: .semibold), color(f.dark ? 0xf3f4f6 : 0x21232a))
        dot(71, 38.5, 3, accent)
        label(f.action, CGRect(x: 79, y: 30, width: width-11, height: 17),
              .systemFont(ofSize: 11.5), accent)
        if f.active {
            dot(endRect.midX, endRect.midY, 15, color(f.dark ? 0xe84959 : 0xdc3546))
            line(169, 30, 185, 30, 3.8, .white, curve: -5)
            for x: CGFloat in [169,185] { line(x, 30, x, 32, 4.5, .white) }
        }
        let close = color(f.dark ? 0xa9b8d1 : 0x68778f)
        line(204, 25, 212, 33, 1.5, close)
        line(212, 25, 204, 33, 1.5, close)
    }

    func apply(_ next: Frame) {
        guard !hiddenByUser, let panel = window else { return }
        let first = data == nil
        let changed = data?.state != next.state
        data = next
        if changed {
            motion?.invalidate()
            motion = nil
            if next.state != .off && next.state != .error && next.state != .muted &&
                !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
                let slow = next.state == .armed || next.state == .listening
                motion = Timer.scheduledTimer(timeInterval: slow ? 0.12 : 0.06, target: self,
                                              selector: #selector(animateFace(_:)), userInfo: nil, repeats: true)
            }
        }
        removeAllToolTips()
        tipOwners = [hideText as NSString, next.hangup as NSString, (next.label + "  " + next.action) as NSString]
        addToolTip(closeRect, owner: tipOwners[0], userData: nil)
        if next.active { addToolTip(endRect, owner: tipOwners[1], userData: nil) }
        addToolTip(CGRect(x: 0, y: 0, width: next.active ? 160 : 193, height: bounds.height),
                   owner: tipOwners[2], userData: nil)
        needsDisplay = true
        if first {
            followWindow()
            panel.orderFrontRegardless()
        } else if !manual && press == nil {
            place()
        }
    }
    @objc private func animateFace(_ timer: Timer) { needsDisplay = true }

    // When DSH is minimized, leave the last verified anchor in place. A
    // user drag wins until this helper exits. Clamp on desktop reconfiguration.
    @objc func followWindow(_ timer: Timer? = nil) {
        guard data != nil, !hiddenByUser, press == nil, let first = NSScreen.screens.first else { return }
        if !manual, let area = desktopBounds(owners, top: first.frame.maxY) {
            lastHost = area
        }
        place()
    }
    private func place() {
        guard let f = data, let panel = window, let primary = NSScreen.screens.first else { return }
        if manual { move(to: panel.frame.origin); return }
        var point = CGPoint(x: primary.visibleFrame.midX, y: primary.visibleFrame.maxY)
        if let area = lastHost {
            point = CGPoint(x: area.minX + area.width * f.anchor.x,
                            y: area.maxY - area.height * f.anchor.y)
        }
        move(to: CGPoint(x: point.x - robotSize.width / 2, y: point.y - robotSize.height - 6))
    }
    private func move(to pos: CGPoint) {
        guard let panel = window else { return }
        let target = NSRect(origin: pos, size: robotSize)
        func distance(_ screen: NSScreen) -> CGFloat {
            let frame = screen.frame
            let dx = target.midX - max(frame.minX, min(frame.maxX, target.midX))
            let dy = target.midY - max(frame.minY, min(frame.maxY, target.midY))
            return dx*dx + dy*dy
        }
        guard let nearest = NSScreen.screens.min(by: { distance($0) < distance($1) }) else { return }
        let origin = fit(pos, in: nearest.visibleFrame)
        if origin != panel.frame.origin { panel.setFrameOrigin(origin) }
    }
    private func command(at point: CGPoint) -> Command? {
        guard bounds.contains(point) else { return nil }
        if closeRect.contains(point) { return .hide }
        if data?.active == true && endRect.contains(point) { return .hangup }
        return .primary
    }
    private func send(_ cmd: Command) {
        guard !hiddenByUser, data?.permits(cmd) == true else { return }
        if cmd == .hide {
            hiddenByUser = true
            motion?.invalidate()
            window?.orderOut(nil)
        }
        sendLine(cmd.rawValue)
    }
    override func mouseDown(with event: NSEvent) {
        guard let f = data, let panel = window,
              let hit = command(at: convert(event.locationInWindow, from: nil)) else { return }
        dragged = false
        press = (NSEvent.mouseLocation, panel.frame.origin, hit, f.state)
    }
    override func mouseDragged(with event: NSEvent) {
        guard let start = press, start.target == .primary else { return }
        let now = NSEvent.mouseLocation
        let dx = now.x - start.point.x, dy = now.y - start.point.y
        guard dragged || abs(dx) >= 4 || abs(dy) >= 4 else { return }
        dragged = true
        manual = true
        move(to: CGPoint(x: start.origin.x + dx, y: start.origin.y + dy))
    }
    override func mouseUp(with event: NSEvent) {
        defer { press = nil }
        guard let start = press, !dragged, start.phase == data?.state,
              start.target == command(at: convert(event.locationInWindow, from: nil)) else { return }
        send(start.target)
    }
    @objc private func hideRobot() { send(.hide) }
    override func rightMouseDown(with event: NSEvent) {
        let menu = NSMenu()
        menu.addItem(withTitle: hideText, action: #selector(hideRobot), keyEquivalent: "").target = self
        NSMenu.popUpContextMenu(menu, with: event, for: self)
    }
    override func resetCursorRects() { addCursorRect(bounds, cursor: .pointingHand) }
}

if CommandLine.arguments.contains("-SelfTest") {
    // No NSApplication, window, event tap or screen query.
    for pose in Pose.allCases {
        let json = """
        {"state":"\(pose.rawValue)","label":"小智","action":"A","hangup":"End","active":false,"enabled":true,"dark":true}
        """
        guard let f = Frame.parse(json) else { fatalError("Invalid frame") }
        precondition(f.state == pose && f.anchor == CGPoint(x: 0.5, y: 0))
        precondition(f.permits(.primary) && f.permits(.hide) && !f.permits(.hangup))
    }
    precondition(Frame.parse("{}") == nil)
    precondition(fit(CGPoint(x: -99, y: 999), in: CGRect(x: -1280, y: 0, width: 1280, height: 800))
                 == CGPoint(x: -224, y: 742))
    sendLine("ok")
    exit(0)
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let panel = PetPanel(contentRect: NSRect(origin: .zero, size: robotSize),
                     styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
panel.isOpaque = false
panel.backgroundColor = .clear
panel.hasShadow = true
panel.isFloatingPanel = true
panel.hidesOnDeactivate = false
panel.isReleasedWhenClosed = false
panel.level = .floating
panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
let robot = RobotView(frame: NSRect(origin: .zero, size: robotSize))
panel.contentView = robot
let tracker = Timer.scheduledTimer(timeInterval: 0.5, target: robot, selector: #selector(RobotView.followWindow(_:)),
                                  userInfo: nil, repeats: true)
tracker.tolerance = 0.08
DispatchQueue.global(qos: .userInitiated).async {
    while let line = readLine() {
        if let next = Frame.parse(line) { DispatchQueue.main.async { robot.apply(next) } }
    }
    DispatchQueue.main.async { app.terminate(nil) }
}
sendLine("ready")
app.run()
