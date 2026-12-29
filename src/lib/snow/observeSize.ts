/** Report the host's size in CSS and device px, now and when it changes. */
export function observeSize(
  host: HTMLElement,
  onSize: (width: number, height: number, dpr: number) => void,
) {
  const measure = () => {
    const { width, height } = host.getBoundingClientRect()
    if (width && height) onSize(width, height, window.devicePixelRatio || 1)
  }
  const observer = new ResizeObserver(measure)
  observer.observe(host)
  // Moving to another screen or zooming can change the ratio, not the size.
  let query: MediaQueryList | undefined
  const watchDpr = () => {
    query?.removeEventListener('change', onDpr)
    query = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
    query.addEventListener('change', onDpr)
  }
  const onDpr = () => {
    watchDpr()
    measure()
  }
  watchDpr()
  measure()
  return () => {
    observer.disconnect()
    query?.removeEventListener('change', onDpr)
  }
}
