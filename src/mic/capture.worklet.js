// Runs on the audio thread: copies samples into pooled buffers and hands them to the analysis worker.
const HOP = 512;

class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pool = Array.from({ length: 12 }, () => new Float32Array(HOP));
    this.current = this.pool.pop();
    this.filled = 0;
    this.port.onmessage = ({ data }) => {
      this.out = data;
      this.out.onmessage = ({ data: buffer }) => this.pool.push(buffer);
    };
  }

  process([input]) {
    const samples = input[0];
    if (!samples || !this.out || !this.current) {
      this.current ??= this.pool.pop();
      return true;
    }
    this.current.set(samples, this.filled);
    this.filled += samples.length;
    if (this.filled >= HOP) {
      this.out.postMessage({ samples: this.current, time: currentTime + samples.length / sampleRate }, [this.current.buffer]);
      this.current = this.pool.pop();
      this.filled = 0;
    }
    return true;
  }
}

registerProcessor('capture', Capture);
