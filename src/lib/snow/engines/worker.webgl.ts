import { createWebglRenderer } from './webgl'
import { runWorker } from './worker.thread'

runWorker((canvas) => createWebglRenderer(canvas))
