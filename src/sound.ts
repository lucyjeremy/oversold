/** Three small noises, made here, without a file. They only play after somebody pressed a button. */
import { keep, recall } from "./store";

let context: AudioContext | null = null;
let on = recall("sound") !== "off";
export const isOn = () => on;
export function toggle() {
  on = !on;
  keep("sound", on ? "on" : "off", true);
  if (on) play("stamp");
  return on;
}

export function play(what: "stamp" | "down" | "win" | "lose") {
  if (!on) return;
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume();
    const tone = (type: OscillatorType, from: number, to: number, at: number, length: number, volume: number) => {
      const start = context!.currentTime + at;
      const wave = context!.createOscillator();
      const gain = context!.createGain();
      wave.type = type;
      wave.frequency.setValueAtTime(from, start);
      wave.frequency.exponentialRampToValueAtTime(to, start + length);
      gain.gain.setValueAtTime(volume, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
      wave.connect(gain).connect(context!.destination);
      wave.start(start);
      wave.stop(start + length);
    };
    if (what === "stamp") tone("triangle", 190, 48, 0, 0.13, 0.32);
    if (what === "down") { tone("sawtooth", 210, 26, 0, 0.55, 0.13); tone("sine", 105, 20, 0, 0.6, 0.2); }
    if (what === "win") { tone("triangle", 523, 523, 0, 0.16, 0.16); tone("triangle", 784, 784, 0.12, 0.34, 0.16); }
    if (what === "lose") { tone("triangle", 233, 220, 0, 0.2, 0.15); tone("triangle", 175, 156, 0.17, 0.42, 0.15); }
  } catch {
    // No sound is fine.
  }
}
