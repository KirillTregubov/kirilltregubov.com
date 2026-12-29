import { createCanvas2dRenderer } from './canvas2d'
import { runWorker } from './worker.thread'

runWorker(createCanvas2dRenderer)
