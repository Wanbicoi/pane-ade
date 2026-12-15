type Disposable = () => void;

export class DisposableStore {
  private items: Disposable[] = [];
  private disposed = false;

  add(disposable: Disposable): Disposable {
    if (this.disposed) {
      disposable();
      return () => {};
    }
    this.items.push(disposable);
    return () => {
      const index = this.items.indexOf(disposable);
      if (index >= 0) this.items.splice(index, 1);
    };
  }

  // @unit sdk.disposable-store-dispose Dispose every entry, then report the failures together
  // One failing disposable must not leave the rest unrun, so errors
  // are collected and thrown as one aggregate after the loop.
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const errors: unknown[] = [];
    for (const item of this.items.splice(0).reverse()) {
      try {
        item();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, "one or more disposables failed");
    }
  }
}
