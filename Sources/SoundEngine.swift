import AVFoundation

/// Purr and meow, synthesised in real time (no audio files).
/// Purr: low filtered noise pulsed ~26 times a second.
/// Meow: a harmonic voice whose pitch rises and falls while two "mouth" formants slide (mee-ow).
final class SoundEngine {
    private let engine = AVAudioEngine()
    private var source: AVAudioSourceNode?
    private var running = false
    private var idleTicks = 0
    private var stopTimer: Timer?

    var volume: Float = 0.6

    // audio-thread state
    private var sampleRate: Double = 44_100
    private var purrTarget: Float = 0
    private var purrGain: Float = 0
    private var purrPhase: Double = 0
    private var breathPhase: Double = 0
    private var lp1: Float = 0
    private var lp2: Float = 0
    private var seed: UInt32 = 12_345
    private var meowOn = false
    private var meowT: Double = 0
    private var meowDur: Double = 0.6
    private var meowPitch: Double = 1
    private var meowPhase: Double = 0
    private var vibPhase: Double = 0

    func setPurring(_ on: Bool) {
        purrTarget = on ? 0.55 : 0
        if on { ensureRunning() }
    }

    func meow() {
        meowPitch = Double.random(in: 0.9...1.18)
        meowDur = Double.random(in: 0.5...0.72)
        meowT = 0
        meowPhase = 0
        meowOn = true
        ensureRunning()
    }

    private func ensureRunning() {
        if source == nil {
            let sr = engine.outputNode.outputFormat(forBus: 0).sampleRate
            sampleRate = sr > 0 ? sr : 44_100
            guard let fmt = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1) else { return }
            let node = AVAudioSourceNode(format: fmt) { [unowned self] _, _, frameCount, abl -> OSStatus in
                self.render(frames: Int(frameCount), abl: abl)
                return noErr
            }
            engine.attach(node)
            engine.connect(node, to: engine.mainMixerNode, format: fmt)
            source = node
        }
        if !running {
            do { try engine.start(); running = true } catch { running = false }
        }
        idleTicks = 0
        if stopTimer == nil {
            // stop the audio engine when silent for a while, so it uses no CPU
            stopTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
                guard let self = self else { return }
                if self.purrTarget == 0 && !self.meowOn && self.purrGain < 0.001 {
                    self.idleTicks += 1
                    if self.idleTicks > 4 {
                        self.engine.stop()
                        self.running = false
                        self.stopTimer?.invalidate()
                        self.stopTimer = nil
                    }
                } else {
                    self.idleTicks = 0
                }
            }
        }
    }

    private func noise() -> Float {
        seed = seed &* 1_664_525 &+ 1_013_904_223
        return Float(seed >> 9) / Float(1 << 23) * 2 - 1
    }

    @inline(__always) private func formant(_ f: Double, _ center: Double, _ width: Double) -> Double {
        let x = (f - center) / width
        return exp(-x * x)
    }

    private func render(frames: Int, abl: UnsafeMutablePointer<AudioBufferList>) {
        let buffers = UnsafeMutableAudioBufferListPointer(abl)
        let sr = sampleRate
        let vol = volume
        let pTarget = purrTarget
        for i in 0..<frames {
            var out: Float = 0

            // Purr
            purrGain += (pTarget - purrGain) * 0.0004
            if purrGain > 0.0005 {
                purrPhase += 26.0 / sr; if purrPhase >= 1 { purrPhase -= 1 }
                breathPhase += 0.42 / sr; if breathPhase >= 1 { breathPhase -= 1 }
                let w = noise()
                lp1 += (w - lp1) * 0.03
                lp2 += (lp1 - lp2) * 0.06
                let pulse = Float(pow(0.5 + 0.5 * sin(2 * Double.pi * purrPhase), 3))
                let br = Float(0.6 + 0.4 * sin(2 * Double.pi * breathPhase))
                out += lp2 * pulse * br * 7 * purrGain
            }

            // Meow
            if meowOn {
                let u = meowT / meowDur
                if u >= 1 {
                    meowOn = false
                } else {
                    vibPhase += 5.5 / sr
                    let contour = sin(Double.pi * pow(u, 0.75))
                    let f0 = (430 + 330 * contour - 70 * u) * meowPitch * (1 + 0.012 * sin(2 * Double.pi * vibPhase))
                    meowPhase += f0 / sr
                    if meowPhase >= 1 { meowPhase -= 1 }
                    // "mee" -> "aa" -> "ow": first formant opens then closes, second slides down
                    let f1 = 650 + 450 * contour - 150 * u
                    let f2 = 2100 - 900 * u
                    var v = 0.0
                    for k in 1...14 {
                        let fk = f0 * Double(k)
                        if fk > sr * 0.45 { break }
                        let g = formant(fk, f1, 260) + 0.55 * formant(fk, f2, 380) + 0.08 / Double(k)
                        v += g * sin(2 * Double.pi * meowPhase * Double(k))
                    }
                    let attack = min(1, u / 0.08)
                    let release = min(1, (1 - u) / 0.3)
                    let env = attack * release * release
                    out += Float(v * env * 0.16) + noise() * Float(env) * 0.006
                    meowT += 1 / sr
                }
            }

            let s = out * vol
            for b in buffers {
                b.mData?.assumingMemoryBound(to: Float.self)[i] = s
            }
        }
    }
}
