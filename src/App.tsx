import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { ReactFlowProvider } from '@xyflow/react'
import type { FocusRequest, Mode, Person, PersonInput } from './types'
import { useWorkflow } from './hooks/useWorkflow'
import { useAuth } from './hooks/useAuth'
import { useNotifications } from './hooks/useNotifications'
import WorkflowCanvas from './components/canvas/WorkflowCanvas'
import CanvasToolbar from './components/toolbar/CanvasToolbar'
import GridBackground from './components/GridBackground'
import TabBar, { type TabId } from './components/tabs/TabBar'
import ReadyView from './components/views/ReadyView'
import CargoView from './components/views/CargoView'
import { useCargoWeekday } from './hooks/useCargo'
import { citiesOnCargo } from './utils/cargo'
import { cityIdOf } from './services/relationshipService'
import UserMenu, { type AdminAction } from './components/menus/UserMenu'
import AttachmentsMenu from './components/attachments/AttachmentsMenu'
import ChatWidget from './components/chat/ChatWidget'
import LoginScreen from './components/LoginScreen'
import PersonModal from './components/modals/PersonModal'
import TagModal from './components/modals/TagModal'
import ClientsModal from './components/modals/ClientsModal'
import CitiesModal from './components/modals/CitiesModal'
import UsersModal from './components/modals/UsersModal'
import PermissionsModal from './components/modals/PermissionsModal'
import { useConfirmDelete } from './components/modals/ConfirmDelete'
import { userCan } from './utils/permissions'
import type { Permission } from './types'

const appModuleStartedAt = performance.now()

type ModalState = { type: 'person'; person: Person | null } | { type: 'tags' } | { type: AdminAction } | null

export default function App() {
  useEffect(() => {
    console.info('[perf] app.initialization', {
      durationMs: Math.round((performance.now() - appModuleStartedAt) * 100) / 100,
      calls: 0
    })
  }, [])
  const auth = useAuth()
  const userId = auth.currentUser?.id ?? null
  const notifications = useNotifications(userId)
  useEffect(() => { window.vcm?.setNotificationCount(notifications.total) }, [notifications.total])
  // Uma única função de checagem, usada na UI e passada ao hook, que também recusa ações sem permissão.
  const can = useCallback((p: Permission) => userCan(auth.currentUser, p), [auth.currentUser])
  const wf = useWorkflow(can, auth.currentUser?.id ?? null)
  const [modal, setModal] = useState<ModalState>(null)
  const confirmDelete = useConfirmDelete()
  const [mode, setMode] = useState<Mode>('pan')
  const [tab, setTab] = useState<TabId>('principal')
  const cargoDay = useCargoWeekday()
  const [focus, setFocus] = useState<FocusRequest | null>(null)

  const focusIds = useCallback((ids: string[], select = false) => setFocus((f) => ({ ids, select, n: (f?.n ?? 0) + 1 })), [])
  const closeModal = useCallback(() => setModal(null), [])

  // Canvas: só itens em aberto. Carga ativa: cidades cadastradas para o dia da carga vigente.
  const canvasData = useMemo(() => ({ ...wf.data, people: wf.openPeople }), [wf.data, wf.openPeople])
  const activeCityIds = useMemo(
    () => new Set(citiesOnCargo(wf.data.cityRecords, cargoDay).map((c) => cityIdOf(c.name))),
    [wf.data.cityRecords, cargoDay]
  )
  const readyCount = useMemo(() => wf.data.people.filter((p) => p.status === 'pronto').length, [wf.data.people])

  const tagUsage = useMemo(() => {
    const u: Record<string, number> = {}
    for (const p of wf.data.people) for (const t of p.tagIds) u[t] = (u[t] ?? 0) + 1
    return u
  }, [wf.data.people])
  const clientUsage = useMemo(() => {
    const u: Record<string, number> = {}
    for (const p of wf.data.people) if (p.clientId) u[p.clientId] = (u[p.clientId] ?? 0) + 1
    return u
  }, [wf.data.people])
  const cityUsage = useMemo(() => {
    const u: Record<string, number> = {}
    for (const c of wf.data.clients) u[c.cityId] = (u[c.cityId] ?? 0) + 1
    return u
  }, [wf.data.clients])

  // O desfazer/refazer é de quem está logado: entrou, saiu ou trocou de usuário = histórico vazio.
  const { clearHistory } = wf
  useLayoutEffect(() => clearHistory(), [userId, clearHistory])


  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!userId) return // na tela de login os atalhos não mexem nos dados
      const el = e.target as HTMLElement | null
      if (el?.closest?.('input, textarea, select') || !(e.ctrlKey || e.metaKey)) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); wf.undo() }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); wf.redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [wf.undo, wf.redo, userId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!auth.ready) return <div className="grid h-full place-items-center bg-slate-50 text-sm text-slate-500">Conectando ao Supabase…</div>
  if (!auth.currentUser) return <LoginScreen onLogin={auth.login} serviceError={auth.error} />
  if (!wf.ready) return <div className="grid h-full place-items-center bg-slate-50 text-sm text-slate-500">Carregando dados compartilhados…{wf.saveError && <span role="alert" className="mt-2 text-red-600">{wf.saveError}</span>}</div>
  if (wf.loadError) return <div className="grid h-full place-items-center bg-slate-50 p-6"><div role="alert" className="max-w-lg space-y-3 rounded-xl border border-red-200 bg-white p-5 text-sm text-slate-700 shadow"><h1 className="font-semibold">Não foi possível carregar os dados compartilhados</h1><p className="break-words text-red-700">{wf.loadError}</p><button className="rounded-lg bg-slate-900 px-3 py-2 text-white" onClick={wf.retryLoad}>Tentar novamente</button></div></div>

  // Pontos de entrada protegidos: abrir o modal só com permissão (e o hook valida de novo ao executar).
  const openAddPerson = () => { if (can('addPerson')) setModal({ type: 'person', person: null }) }
  const openTags = () => { if (can('manageTags')) setModal({ type: 'tags' }) }
  const openAdmin = (a: AdminAction) => {
    if ((a === 'permissions' || a === 'users') && auth.currentUser?.role === 'admin') setModal({ type: a })
    else if (a === 'clients' && can('manageClients')) setModal({ type: a })
    else if (a === 'cities' && can('manageCities')) setModal({ type: a })
  }

  const savePerson = (input: PersonInput) => {
    if (modal?.type !== 'person') return
    if (modal.person) { wf.updatePerson(modal.person.id, input); focusIds([modal.person.id]) }
    else {
      const id = wf.addPerson(input)
      if (id) focusIds([id], true)
    }
    setModal(null)
  }

  return (
    <ReactFlowProvider>
      <div className="relative h-full w-full overflow-hidden">
        {(wf.saving || wf.saveError) && <div role={wf.saveError ? 'alert' : 'status'} className={`fixed left-1/2 top-3 z-50 -translate-x-1/2 rounded-xl border px-4 py-2 text-sm shadow ${wf.saveError ? 'border-red-200 bg-red-50 text-red-700' : 'border-sky-200 bg-sky-50 text-sky-800'}`}>{wf.saveError ? `Falha ao salvar no servidor: ${wf.saveError}` : 'Salvando no servidor…'}</div>}
        <div className={tab === 'principal' ? 'absolute inset-0' : 'hidden'}>
          <WorkflowCanvas
            data={canvasData} graph={wf.graph} mode={mode} focus={focus} active={tab === 'principal'}
            activeCityIds={activeCityIds}
            onMove={wf.setPositions}
            onEdit={(p) => setModal({ type: 'person', person: p })}
            onDelete={async (ids) => {
              const detail = ids.length > 1 ? `${ids.length} registros serão excluídos.` : undefined
              if (await confirmDelete({ detail })) wf.deletePeople(ids)
            }}
            onSetStatus={wf.setStatus} canChangeStatus={can('changeStatus')}
            canEditOrders={can('editOrders')} canDeleteOrders={can('deleteOrders')}
          />
        </div>
        {tab === 'pronto' && (
          <div className="vcm-dark-grid absolute inset-0">
            <GridBackground />
            <ReadyView people={wf.data.people} tags={wf.data.tags} canChangeStatus={can('changeStatus')} onSetStatus={wf.setStatus} />
          </div>
        )}
        {tab === 'carga' && (
          <div className="vcm-dark-grid absolute inset-0">
            <GridBackground />
            <CargoView people={wf.data.people} tags={wf.data.tags} cities={wf.data.cityRecords} weekday={cargoDay} />
          </div>
        )}
        <AttachmentsMenu key={userId} userId={auth.currentUser.id} onRead={notifications.refresh} />
        <ChatWidget key={userId} user={auth.currentUser} unreadCount={notifications.messages} onRead={notifications.refresh} />
        <TabBar tab={tab} onChange={setTab} readyCount={readyCount} cargoActive={activeCityIds.size > 0} />
        <UserMenu name={auth.currentUser.name} isAdmin={auth.currentUser.role === 'admin'} canManageClients={can('manageClients')} canManageCities={can('manageCities')} onAdmin={openAdmin} onLogout={() => { setModal(null); auth.logout() }} />
        {tab === 'principal' && <CanvasToolbar
          mode={mode} setMode={setMode}
          onAdd={openAddPerson}
          onTags={openTags}
          canAddPerson={can('addPerson')} canManageTags={can('manageTags')}
          onAutoArrange={() => { wf.autoArrange(); setTimeout(() => setFocus((f) => ({ ids: wf.data.people.map((p) => p.id), n: (f?.n ?? 0) + 1 })), 50) }}
          undo={wf.undo} redo={wf.redo} canUndo={wf.canUndo} canRedo={wf.canRedo}
        />}
      </div>

      {modal?.type === 'person' && (modal.person !== null || can('addPerson')) && (
        <PersonModal key={modal.person?.id ?? 'new'} person={modal.person} clients={wf.data.clients} cities={wf.data.cityRecords} tags={wf.data.tags}
          onSave={savePerson} onClose={closeModal} onCreateTag={(n) => wf.addTag(n)} canCreateTags={can('manageTags')} canChangeImage={can('addPerson')} onManageClients={can('manageClients') ? () => setModal({ type: 'clients' }) : undefined} />
      )}
      {modal?.type === 'tags' && can('manageTags') && (
        <TagModal tags={wf.data.tags} usage={tagUsage} onClose={closeModal}
          onCreate={(n, c) => wf.addTag(n, c)} onUpdate={wf.updateTag} onDelete={wf.deleteTag} />
      )}
      {modal?.type === 'clients' && can('manageClients') && (
        <ClientsModal clients={wf.data.clients} cities={wf.data.cityRecords} usage={clientUsage} canDeleteOrders={can('deleteOrders')} onClose={closeModal}
          onCreate={wf.addClient} onUpdate={wf.updateClient} onDelete={wf.deleteClient} />
      )}
      {modal?.type === 'cities' && can('manageCities') && (
        <CitiesModal cities={wf.data.cityRecords} usage={cityUsage} onClose={closeModal}
          onCreate={wf.addCity} onUpdate={wf.updateCity} onDelete={wf.deleteCity} />
      )}
      {modal?.type === 'permissions' && auth.currentUser.role === 'admin' && (
        <PermissionsModal users={auth.users} currentId={auth.currentUser.id} onClose={closeModal} onSetPermission={auth.setPermission} />
      )}
      {modal?.type === 'users' && auth.currentUser.role === 'admin' && (
        <UsersModal users={auth.users} currentId={auth.currentUser.id} onClose={closeModal}
          onCreate={auth.addUser} onUpdate={auth.updateUser} onDelete={auth.deleteUser} />
      )}
    </ReactFlowProvider>
  )
}
