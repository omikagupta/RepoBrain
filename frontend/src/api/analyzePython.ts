import type { BrowserAnalysis } from './browserAnalysis'
import type { ImportedSnapshot } from './githubImport'

export function analyzePython(input: ImportedSnapshot, signal: AbortSignal): Promise<BrowserAnalysis> {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./python.worker.ts', import.meta.url), { type: 'module' })
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
  return new Promise((resolve, reject) => {
    const stop = () => {
      worker.terminate()
      deadline.removeEventListener('abort', abort)
    }
    const abort = () => {
      stop()
      reject(signal.aborted ? signal.reason : new Error('Python analysis timed out. Try a smaller project.'))
    }
    deadline.addEventListener('abort', abort, { once: true })
    worker.onmessage = (event: MessageEvent<{ analysis?: BrowserAnalysis; error?: string }>) => {
      stop()
      if (event.data.analysis) resolve(event.data.analysis)
      else reject(new Error(event.data.error ?? 'Python analysis failed.'))
    }
    worker.onerror = () => {
      stop()
      reject(new Error('The Python parser could not start. Refresh the page and try again.'))
    }
    try { worker.postMessage(input) } catch (error) { stop(); reject(error) }
  })
}
