/**
 * Plays the sound of a miss (design 2.9): a short, soft thump with a little noise, as a bow that
 * slips. It goes to the output of the context, after the hall, so it is dry and near.
 *
 * @param context The audio context of the player.
 * @param volume The gain of the volume of the page, from 0 to 1.
 */
export function playMissSound(context: AudioContext, volume: number): void {
  if (context.state !== 'running' || volume <= 0) {
    return;
  }
  const start = context.currentTime + 0.005;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(0.16 * volume, start + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0005, start + 0.22);
  gain.connect(context.destination);

  const tone = context.createOscillator();
  tone.type = 'triangle';
  tone.frequency.setValueAtTime(150, start);
  tone.frequency.exponentialRampToValueAtTime(70, start + 0.18);
  tone.connect(gain);
  tone.start(start);
  tone.stop(start + 0.24);

  const length = Math.round(context.sampleRate * 0.08);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
  }
  const noise = context.createBufferSource();
  noise.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 900;
  filter.Q.value = 0.8;
  const noiseGain = context.createGain();
  noiseGain.gain.value = 0.5;
  noise.connect(filter).connect(noiseGain).connect(gain);
  noise.start(start);
}
