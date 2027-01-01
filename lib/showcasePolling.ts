export function showcasePollDelay(enabled: boolean, visible: boolean, populated: boolean) {
  return enabled && visible ? (populated ? 8_000 : 30_000) : null;
}

type Flight<T> = { epoch: number; promise: Promise<T> };

export function createShowcasePoll<T>(load: () => Promise<T>) {
  let epoch = 0;
  let flight: Flight<T> | undefined;
  return {
    invalidate() { epoch += 1; },
    async read(): Promise<T | undefined> {
      const requestedEpoch = epoch;
      if (flight && flight.epoch !== requestedEpoch) {
        try { await flight.promise; } catch { /* An obsolete response cannot update the view. */ }
      }
      if (requestedEpoch !== epoch) return undefined;
      if (!flight) {
        const promise = Promise.resolve().then(load).finally(() => { flight = undefined; });
        flight = { epoch, promise };
      }
      const result = await flight.promise;
      return requestedEpoch === epoch ? result : undefined;
    },
  };
}
