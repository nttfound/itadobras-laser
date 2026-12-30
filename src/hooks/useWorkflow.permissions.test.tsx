// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Permission, WorkflowData } from '../types'

const repository = vi.hoisted(() => ({ loadWorkflow: vi.fn(), saveWorkflow: vi.fn() }))
vi.mock('../services/workflowRepository', () => repository)
vi.mock('../services/supabase', () => ({ supabase: null }))
import { useWorkflow } from './useWorkflow'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const fixture = (): WorkflowData => ({
  people: [{ id: 'person-1', clientId: 'client-1', name: 'Cliente', city: 'Cidade', tagIds: ['tag-1'], status: 'pendente', createdAt: 1 }],
  tags: [{ id: 'tag-1', name: 'Base', color: '#123456' }],
  clients: [{ id: 'client-1', name: 'Cliente', cityId: 'city-1' }],
  cityRecords: [{ id: 'city-1', name: 'Cidade', weekdays: [1] }], positions: {}
})

async function render(can: (permission: Permission) => boolean) {
  const ref: { current: ReturnType<typeof useWorkflow> | null } = { current: null }
  const root = createRoot(document.createElement('div'))
  function Probe() { ref.current = useWorkflow(can, 'user-1'); return null }
  act(() => root.render(createElement(Probe)))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  return Object.assign(ref as { current: ReturnType<typeof useWorkflow> }, { unmount: () => act(() => root.unmount()) })
}

beforeEach(() => {
  repository.loadWorkflow.mockReset().mockImplementation(async () => fixture())
  repository.saveWorkflow.mockReset().mockResolvedValue(undefined)
})

describe('workflow actions enforce permission checks with Supabase-loaded data', () => {
  it('does not create, edit or delete tags or people without permissions', async () => {
    const wf = await render(() => false)
    const originalPeople = wf.current.data.people
    const originalTags = wf.current.data.tags
    let id: string | null = 'x'
    let tag: unknown = 'x'
    act(() => { id = wf.current.addPerson({ clientId: 'client-1', tagIds: [] }) })
    act(() => { tag = wf.current.addTag('Nova') })
    act(() => wf.current.updateTag('tag-1', { name: 'Alterada' }))
    act(() => wf.current.deleteTag('tag-1'))
    expect(id).toBeNull()
    expect(tag).toBeNull()
    expect(wf.current.data.people).toBe(originalPeople)
    expect(wf.current.data.tags).toBe(originalTags)
    expect(repository.saveWorkflow).not.toHaveBeenCalled()
    wf.unmount()
  })

  it('keeps addPerson and manageTags permissions independent', async () => {
    const onlyAdd = await render((permission) => permission === 'addPerson')
    let id: string | null = null
    let tag: unknown = 'x'
    await act(async () => {
      id = onlyAdd.current.addPerson({ clientId: 'client-1', tagIds: [] })
      tag = onlyAdd.current.addTag('Nova')
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(id).toBeTruthy()
    expect(tag).toBeNull()
    expect(onlyAdd.current.data.people[onlyAdd.current.data.people.length - 1]?.status).toBe('pendente')
    onlyAdd.unmount()

    const onlyTags = await render((permission) => permission === 'manageTags')
    let id2: string | null = 'x'
    let tag2: { name: string } | null = null
    await act(async () => {
      id2 = onlyTags.current.addPerson({ clientId: 'client-1', tagIds: [] })
      tag2 = onlyTags.current.addTag('Nova')
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(id2).toBeNull()
    expect(tag2).toMatchObject({ name: 'Nova' })
    expect(onlyTags.current.data.tags.some((item) => item.name === 'Nova')).toBe(true)
    onlyTags.unmount()
  })

  it('does not change status without changeStatus permission', async () => {
    const wf = await render((permission) => permission !== 'changeStatus')
    act(() => wf.current.setStatus('person-1', 'produzindo'))
    expect(wf.current.data.people[0].status).toBe('pendente')
    expect(wf.current.data.people[0].finishedAt).toBeUndefined()
    expect(repository.saveWorkflow).not.toHaveBeenCalled()
    wf.unmount()
  })

  it('allows status changes only with changeStatus permission', async () => {
    const wf = await render((permission) => permission === 'changeStatus')
    await act(async () => { wf.current.setStatus('person-1', 'produzindo'); await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(wf.current.data.people[0].status).toBe('produzindo')
    await act(async () => { wf.current.setStatus('person-1', 'pronto'); await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(wf.current.data.people[0].status).toBe('pronto')
    expect(wf.current.data.people[0].finishedAt).toBeTruthy()
    await act(async () => { wf.current.setStatus('person-1', 'pendente'); await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(wf.current.data.people[0].status).toBe('pendente')
    wf.unmount()
  })

  it('requires addPerson permission to replace or remove an image', async () => {
    const image = { id: 'i', publicId: 'visual-connection-manager/pessoas/c_0123456789abcdef', url: 'https://res.cloudinary.com/x/image/upload/v1/a.webp', format: 'webp', bytes: 1, uploadedAt: 1, ownerId: 'c', ownerType: 'pessoa' as const }
    let allowed = true
    const wf = await render((permission) => permission === 'editOrders' || (permission === 'addPerson' && allowed))
    await act(async () => { wf.current.updatePerson('person-1', { clientId: 'client-1', tagIds: ['tag-1'], image }); await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(wf.current.data.people[0].image).toEqual(image)
    allowed = false
    await act(async () => { wf.current.updatePerson('person-1', { clientId: 'client-1', tagIds: ['tag-1'], notes: 'só observação', image: null }); await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(wf.current.data.people[0].image).toEqual(image)
    expect(wf.current.data.people[0].notes).toBe('só observação')
    allowed = true
    await act(async () => { wf.current.updatePerson('person-1', { clientId: 'client-1', tagIds: ['tag-1'], image: null }); await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(wf.current.data.people[0].image).toBeUndefined()
    wf.unmount()
  })

  it('applies Cloudinary migration metadata without adding undo history', async () => {
    const wf = await render(() => true)
    const before = wf.current.canUndo
    const image = { id: 'i', publicId: 'visual-connection-manager/pessoas/c_0123456789abcdef', url: 'https://res.cloudinary.com/x/image/upload/v1/a.webp', format: 'webp', bytes: 1, uploadedAt: 1, ownerId: 'c', ownerType: 'pessoa' as const }
    act(() => wf.current.applyCloudImages([{ personId: 'person-1', image }]))
    expect(wf.current.data.people[0].image).toEqual(image)
    expect(wf.current.canUndo).toBe(before)
    wf.unmount()
  })

  it('keeps order edit and delete permissions independent and protects client and city actions', async () => {
    const onlyEdit = await render((permission) => permission === 'editOrders')
    await act(async () => { onlyEdit.current.updatePerson('person-1', { clientId: 'client-1', tagIds: ['tag-1'], notes: 'editado' }); await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(onlyEdit.current.data.people[0].notes).toBe('editado')
    act(() => onlyEdit.current.deletePeople(['person-1']))
    expect(onlyEdit.current.data.people).toHaveLength(1)
    expect(onlyEdit.current.addClient('Outro', 'city-1')).toMatch(/Sem permissão/)
    expect(onlyEdit.current.addCity('Outra', [1])).toMatch(/Sem permissão/)
    onlyEdit.unmount()

    const clientsOnly = await render((permission) => permission === 'manageClients')
    expect(clientsOnly.current.addClient('Outro', 'city-1')).toBeNull()
    expect(clientsOnly.current.addCity('Outra', [1])).toMatch(/Sem permissão/)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    clientsOnly.unmount()

    repository.saveWorkflow.mockClear()
    const none = await render(() => false)
    act(() => none.current.updatePerson('person-1', { clientId: 'client-1', tagIds: [], notes: 'bloqueado' }))
    act(() => none.current.deletePeople(['person-1']))
    expect(none.current.data.people[0].notes).toBeUndefined()
    expect(none.current.data.people).toHaveLength(1)
    expect(repository.saveWorkflow).not.toHaveBeenCalled()
    none.unmount()
  })
})
