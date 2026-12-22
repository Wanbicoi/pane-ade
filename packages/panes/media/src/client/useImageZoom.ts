import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import type { SourceSnapshot } from "./source.ts";
import {
  clampPan,
  clampScale,
  fitScale,
  type Gesture,
  pinchGesture,
  pinchView,
  type Size,
  zoomAtPoint,
} from "./view.ts";

const ZOOM_FACTOR = 1.15;

// A pointer's position relative to the stage center, as the wheel's is.
function stagePoint(event: ReactPointerEvent<HTMLDivElement>): { x: number; y: number } {
  const rect = event.currentTarget.getBoundingClientRect();
  return {
    x: event.clientX - rect.left - rect.width / 2,
    y: event.clientY - rect.top - rect.height / 2,
  };
}

interface ImageZoomModel {
  stageRef: RefObject<HTMLDivElement | null>;
  natural: Size | null;
  scale: number;
  content: Size;
  clamped: { x: number; y: number };
  loadError: string | null;
  zoomTo(nextScale: number, pointer?: { x: number; y: number }): void;
  zoomIn(): void;
  zoomOut(): void;
  fitToStage(): void;
  actualSize(): void;
  onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void;
  onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void;
  onPointerUp(event: ReactPointerEvent<HTMLDivElement>): void;
  onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void;
  onDoubleClick(): void;
  onImageLoad(event: SyntheticEvent<HTMLImageElement>): void;
  onImageError(): void;
}

// @unit media.image-zoom Own the stage measurement, zoom, pan and drag of an image pane
// The stage is measured with a ResizeObserver and the wheel listener
// is non-passive, so both live here rather than in the view. A new image URL
// resets the view to fit.
export function useImageZoom(source: SourceSnapshot, initialNatural: Size | null): ImageZoomModel {
  const stageRef = useRef<HTMLDivElement>(null);
  const wheelRef = useRef<(event: WheelEvent) => void>(() => {});
  const dragRef = useRef<{ x: number; y: number } | undefined>(undefined);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<Gesture | undefined>(undefined);
  // The view as the last pinch left it. Pointer moves can arrive before the
  // next render, so a pinch builds on this, not on the render's scale and pan.
  const pinchViewRef = useRef<{ scale: number; x: number; y: number } | undefined>(undefined);

  const [stage, setStage] = useState<Size>({ width: 0, height: 0 });
  const [natural, setNatural] = useState<Size | null>(initialNatural);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [loadError, setLoadError] = useState<string | null>(null);

  // @unit media.observe-stage Keep the stage size in step with the window
  useEffect(() => {
    const element = stageRef.current;
    if (!element) return undefined;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setStage({ width: rect.width, height: rect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // @unit media.reset-view Fit a newly loaded image to the stage
  // Reset the view when the image URL changes.
  useEffect(() => {
    if (source.url === null) return;
    setNatural(null);
    setLoadError(null);
    setZoom("fit");
    setPan({ x: 0, y: 0 });
  }, [source.url]);

  // @call media.fit-scale Scale to fit without upscaling
  const fit = natural ? fitScale(stage, natural) : 1;
  const scale = natural ? (zoom === "fit" ? fit : clampScale(zoom, fit)) : 1;
  const content = natural
    ? { width: natural.width * scale, height: natural.height * scale }
    : { width: 0, height: 0 };
  const clamped = clampPan(pan, content, stage);

  // @unit media.zoom-to Zoom around a point and keep the image reachable
  function zoomTo(nextScale: number, pointer: { x: number; y: number } = { x: 0, y: 0 }): void {
    if (!natural) return;
    const next = clampScale(nextScale, fit);
    setZoom(next);
    // @call media.zoom-at-point Keep the point under the cursor fixed
    // @call media.clamp-pan Keep the image inside the stage
    setPan(
      clampPan(
        zoomAtPoint({ scale, x: clamped.x, y: clamped.y }, pointer, next),
        { width: natural.width * next, height: natural.height * next },
        stage,
      ),
    );
  }

  function resetPan(): void {
    setPan({ x: 0, y: 0 });
  }

  // @unit media.zoom-wheel Zoom with the mouse wheel
  function handleWheel(event: WheelEvent): void {
    if (!natural) return;
    const element = stageRef.current;
    if (!element) return;
    event.preventDefault();
    const rect = element.getBoundingClientRect();
    // @call media.zoom-to Zoom toward the pointer
    zoomTo(scale * (event.deltaY < 0 ? ZOOM_FACTOR : 1 / ZOOM_FACTOR), {
      x: event.clientX - rect.left - rect.width / 2,
      y: event.clientY - rect.top - rect.height / 2,
    });
  }
  wheelRef.current = handleWheel;

  useEffect(() => {
    const element = stageRef.current;
    if (!element) return undefined;
    const listener = (event: WheelEvent): void => wheelRef.current(event);
    element.addEventListener("wheel", listener, { passive: false });
    return () => element.removeEventListener("wheel", listener);
  }, []);

  // @unit media.pinch-track Follow every pointer on the stage: two pinch, one drags
  // Points are kept relative to the stage center. When the set changes, the
  // pinch baseline and the drag start are taken again, so lifting one finger
  // leaves the image where it is and the other finger drags from there.
  function addPointer(event: ReactPointerEvent<HTMLDivElement>): void {
    pointersRef.current.set(event.pointerId, stagePoint(event));
    regroupPointers();
  }

  function removePointer(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!pointersRef.current.delete(event.pointerId)) return;
    regroupPointers();
  }

  // Take the pinch baseline and the drag start again from the pointers that remain.
  function regroupPointers(): void {
    const points = [...pointersRef.current.values()];
    const first = points[0];
    const second = points[1];
    // @call media.pinch-gesture Read the two fingers' distance and midpoint
    pinchRef.current = first && second ? pinchGesture(first, second) : undefined;
    dragRef.current = first && points.length === 1 ? first : undefined;
    if (second) pinchViewRef.current = { scale, x: clamped.x, y: clamped.y };
  }

  // @unit media.drag-start Start dragging the image, or pinching with a second finger
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!natural) return;
    // Focus without scrolling: the card body would otherwise jump to show the stage.
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    addPointer(event);
  }

  // @unit media.drag-pan Pan the image while dragging
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    const points = pointersRef.current;
    if (!points.has(event.pointerId)) return;
    const here = stagePoint(event);
    points.set(event.pointerId, here);
    const [first, second] = [...points.values()];
    if (first && second) {
      // @call media.pinch-zoom Zoom and pan with the two fingers
      pinchTo(pinchGesture(first, second));
      return;
    }
    const start = dragRef.current;
    if (!start) return;
    dragRef.current = here;
    // @call media.clamp-pan Keep the image inside the stage
    setPan(
      clampPan(
        { x: clamped.x + here.x - start.x, y: clamped.y + here.y - start.y },
        content,
        stage,
      ),
    );
  }

  // Scale by how far the fingers moved apart, around where they are, then pan
  // by how far their midpoint moved. The clamp is the same as for the wheel.
  function pinchTo(to: Gesture): void {
    const from = pinchRef.current;
    if (!natural || to.distance === 0) return;
    pinchRef.current = to;
    const view = pinchViewRef.current;
    if (!from || !view || from.distance === 0) return;
    // @call media.pinch-zoom Scale around the midpoint, then pan by its move
    const next = pinchView(view, from, to);
    const nextScale = clampScale(next.scale, fit);
    // @call media.clamp-pan Keep the image inside the stage
    const nextPan = clampPan(
      { x: next.x, y: next.y },
      { width: natural.width * nextScale, height: natural.height * nextScale },
      stage,
    );
    pinchViewRef.current = { scale: nextScale, ...nextPan };
    setZoom(nextScale);
    setPan(nextPan);
  }

  // @unit media.drag-end Stop dragging or pinching when a finger lifts
  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>): void {
    removePointer(event);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  // @unit media.zoom-keys Zoom and reset with 0, 1, + and -
  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (!natural) return;
    switch (event.key) {
      case "0":
        setZoom("fit");
        resetPan();
        break;
      case "1":
        setZoom(1);
        resetPan();
        break;
      case "+":
      case "=":
        // @call media.zoom-to Zoom in
        zoomTo(scale * ZOOM_FACTOR);
        break;
      case "-":
      case "_":
        zoomTo(scale / ZOOM_FACTOR);
        break;
      default:
    }
  }

  return {
    stageRef,
    natural,
    scale,
    content,
    clamped,
    loadError,
    zoomTo,
    // @unit media.zoom-in Zoom in one step
    zoomIn: () =>
      // @call media.zoom-to Zoom toward the center
      zoomTo(scale * ZOOM_FACTOR),
    // @unit media.zoom-out Zoom out one step
    zoomOut: () =>
      // @call media.zoom-to Zoom toward the center
      zoomTo(scale / ZOOM_FACTOR),
    // @unit media.fit-to-stage Fit the image to the window
    fitToStage: () => {
      setZoom("fit");
      resetPan();
    },
    // @unit media.actual-size Show the image at 1:1
    actualSize: () => {
      setZoom(1);
      resetPan();
    },
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onKeyDown,
    // @unit media.toggle-fit Toggle between fit and 1:1
    onDoubleClick: () => {
      if (zoom === "fit") {
        setZoom(1);
      } else {
        setZoom("fit");
      }
      resetPan();
    },
    // @unit media.measure-image Measure the image once it loads
    onImageLoad: (event) => {
      setNatural({
        width: event.currentTarget.naturalWidth,
        height: event.currentTarget.naturalHeight,
      });
    },
    onImageError: () => setLoadError("this browser cannot decode this image"),
  };
}
