// lib/neura/microphone.js
// Cuts the microphone stream the study page already has (components/study/MediaControls.js) into
// spoken sentences for the voice model, with the dashboard's speech detector and resampler
// (lib/backend/protocol.js). Runs in the browser only. The sound is not played back and not kept:
// each sentence goes straight to onSentence as 16-bit PCM at 16 kHz.
//
//   const mic = new SentenceCutter();
//   await mic.start(stream, (pcm) => link.sendAudio(pcm));
//   mic.speaking   true while someone is talking
//   mic.stop()

import {
  Resampler,
  SAMPLE_RATE,
  UtteranceDetector,
  floatToPcm16,
} from "../backend/protocol.js";

// Runs on the audio thread and passes the microphone samples to the page (as in the dashboard)
const CAPTURE_WORKLET = `
class NeuraCapture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) this.port.postMessage(channel.slice(0));
    return true;
  }
}
registerProcessor("neura-capture", NeuraCapture);
`;

export class SentenceCutter {
  constructor() {
    this.speaking = false;
    this.stopped = false;
  }

  async start(stream, onSentence) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const context = new AudioContextClass({ sampleRate: SAMPLE_RATE });
    this.context = context;
    this.workletUrl = URL.createObjectURL(
      new Blob([CAPTURE_WORKLET], { type: "application/javascript" }),
    );
    await context.audioWorklet.addModule(this.workletUrl);
    if (this.stopped) return;
    const source = context.createMediaStreamSource(stream);
    const capture = new AudioWorkletNode(context, "neura-capture");
    const resampler = new Resampler(context.sampleRate);
    const detector = new UtteranceDetector();
    capture.port.onmessage = (event) => {
      if (this.stopped) return;
      for (const sentence of detector.push(resampler.process(event.data)))
        onSentence(floatToPcm16(sentence).buffer);
      this.speaking = detector.speaking;
    };
    source.connect(capture); // nothing goes to the speakers
  }

  stop() {
    this.stopped = true;
    this.context?.close().catch(() => {});
    if (this.workletUrl) URL.revokeObjectURL(this.workletUrl);
  }
}
