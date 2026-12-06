/** Serialize model loading and inference together. Foreground requests take
 * precedence over waiting preloads; a running inference is never interrupted. */
export class ModelJobQueue {
  private running = false;
  private foreground: (() => Promise<void>)[] = [];
  private background: (() => Promise<void>)[] = [];

  run<T>(job: () => Promise<T>, background = false): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      (background ? this.background : this.foreground).push(async () => {
        try { resolve(await job()); } catch (error) { reject(error); }
      });
      this.drain();
    });
  }

  private drain() {
    if (this.running) return;
    const job = this.foreground.shift() ?? this.background.shift();
    if (!job) return;
    this.running = true;
    void job().finally(() => {
      this.running = false;
      this.drain();
    });
  }
}
