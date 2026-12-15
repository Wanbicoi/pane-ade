import { useCallback, useRef } from "react";

/** The reader's own input, bound to the conversation's element. */
interface ReaderInput {
  onWheel(event: { deltaY: number }): void;
  onKeyDown(event: { key: string }): void;
  onPointerDown(): void;
  onPointerUp(): void;
  onPointerCancel(): void;
  onTouchStart(event: { touches: ArrayLike<{ clientY: number }> }): void;
  onTouchMove(event: { touches: ArrayLike<{ clientY: number }> }): void;
}

interface ReaderFollow {
  /** True while the view follows the end: the reader has not moved it up since it last reached the end. */
  following(): boolean;
  /** Stop following: the reader moved the view away from the end. */
  leave(): void;
  /** Follow the end again. */
  rejoin(): void;
  /** Read the scroll position after a scroll event; returns whether the view is at the end. */
  scrolled(box: HTMLElement): boolean;
  input: ReaderInput;
}

const UP_KEYS = new Set(["PageUp", "ArrowUp", "Home"]);

// @unit acp.reader-follow Decide from the reader's own input whether the view follows the end
// Only the reader's input moves the view away from the end: a wheel up, the keys that go up, a
// finger dragged down, or a press that drags the view up. Layout changes and growth never do, so
// the view keeps following a reply that grows or a viewport that settles. Reaching the end again
// follows once more.
export function useReaderFollow(initial: { following: boolean; top: number }): ReaderFollow {
  const left = useRef(!initial.following);
  const pressing = useRef(false);
  const lastTop = useRef(initial.top);
  const touchY = useRef<number | undefined>(undefined);

  const input: ReaderInput = {
    onWheel: (event) => {
      if (event.deltaY < 0) left.current = true;
    },
    onKeyDown: (event) => {
      if (UP_KEYS.has(event.key)) left.current = true;
    },
    onPointerDown: () => {
      pressing.current = true;
    },
    onPointerUp: () => {
      pressing.current = false;
    },
    onPointerCancel: () => {
      pressing.current = false;
    },
    onTouchStart: (event) => {
      touchY.current = event.touches[0]?.clientY;
    },
    onTouchMove: (event) => {
      const y = event.touches[0]?.clientY;
      // A finger moving down the screen scrolls the content up.
      if (y !== undefined && touchY.current !== undefined && y > touchY.current)
        left.current = true;
      touchY.current = y;
    },
  };

  // Stable across renders, so a caller can hold it as a dependency.
  const rejoin = useCallback((): void => {
    left.current = false;
  }, []);

  return {
    following: () => !left.current,
    leave: () => {
      left.current = true;
    },
    rejoin,
    scrolled: (box) => {
      const near = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
      const movedUp = box.scrollTop < lastTop.current;
      lastTop.current = box.scrollTop;
      // A press that drags the view up (the scrollbar) is the reader too.
      if (pressing.current && movedUp) left.current = true;
      if (near) left.current = false;
      return near;
    },
    input,
  };
}
