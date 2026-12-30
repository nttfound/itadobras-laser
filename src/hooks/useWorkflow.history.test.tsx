// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const repository = vi.hoisted(() => ({ loadWorkflow: vi.fn(), saveWorkflow: vi.fn() }))
vi.mock('../services/workflowRepository', () => repository)
vi.mock('../services/supabase', () => ({ supabase: null }))
import { useWorkflow } from './useWorkflow'
import type { WorkflowData } from '../types'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const fixture = (): WorkflowData => ({
  people: [{ id: 'person-1', clientId: 'client-1', name: 'Cliente', city: 'Cidade', tagIds: [], status: 'pendente', createdAt: 1 }],
  tags: [], clients: [{ id: 'client-1', name: 'Cliente', cityId: 'city-1' }],
  cityRecords: [{ id: 'city-1', name: 'Cidade', weekdays: [1] }], positions: {}
})

async function renderWorkflow() {
  const result = { current: null as unknown as ReturnType<typeof useWorkflow> }
  const root = createRoot(document.createElement('div'))
  function Probe() { result.current = useWorkflow(() => true, 'user-1'); return null }
  act(() => root.render(createElement(Probe)))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  return { result, unmount: () => act(() => root.unmount()) }
}

beforeEach(() => {
  repository.loadWorkflow.mockReset().mockImplementation(async () => fixture())
  repository.saveWorkflow.mockReset().mockResolvedValue(undefined)
})

describe('workflow history uses the Supabase repository', () => {
  it('undo, redo and clearHistory keep the loaded data consistent', async () => {
    const { result, unmount } = await renderWorkflow()
    await act(async () => { result.current.addTag('Primeira'); await new Promise((resolve) => setTimeout(resolve, 0)) })
    await act(async () => { result.current.addTag('Segunda'); await new Promise((resolve) => setTimeout(resolve, 0)) })
    await act(async () => { result.current.undo(); await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect([result.current.canUndo, result.current.canRedo]).toEqual([true, true])
    expect(result.current.data.tags.map((tag) => tag.name)).toEqual(['Primeira'])
    const data = result.current.data
    act(() => result.current.clearHistory())
    expect([result.current.canUndo, result.current.canRedo]).toEqual([false, false])
    await act(async () => { result.current.undo(); await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(result.current.data).toBe(data)
    unmount()
  })

  it('sends a pending change to the repository before showing it as saved', async () => {
    const { result, unmount } = await renderWorkflow()
    await act(async () => { result.current.addTag('No servidor'); await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(repository.saveWorkflow).toHaveBeenCalledTimes(1)
    expect(repository.saveWorkflow.mock.calls[0][1].tags.map((tag: { name: string }) => tag.name)).toContain('No servidor')
    expect(result.current.data.tags.map((tag) => tag.name)).toContain('No servidor')
    unmount()
  })

  it('keeps local data unchanged after a write failure and accepts a retry', async () => {
    repository.saveWorkflow.mockRejectedValueOnce(new Error('temporary write failure'))
    const { result, unmount } = await renderWorkflow()
    await act(async () => { result.current.addTag('Retentativa'); await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(result.current.data.tags).toEqual([])
    expect(result.current.saveError).toBe('temporary write failure')
    await act(async () => { result.current.addTag('Retentativa'); await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(result.current.data.tags.map((tag) => tag.name)).toEqual(['Retentativa'])
    expect(result.current.saveError).toBeNull()
    unmount()
  })
})
