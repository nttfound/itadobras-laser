import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronDown, Plus, Search, Users } from 'lucide-react'
import type { CityRecord, Client, CloudImage, Person, PersonInput, Tag } from '../../types'
import { weekdaysText } from '../../utils/constants'
import Modal, { ghostBtn, inputCls, primaryBtn } from './Modal'
import TagChip from '../TagChip'
import ImageField, { type ImageState } from './ImageField'
import { ImageError, imageSources, processImage, uploadImage } from '../../services/imageService'
import { useImagePaste } from '../../hooks/useImagePaste'

interface Props {
  person: Person | null
  clients: Client[]
  cities: CityRecord[]
  tags: Tag[]
  onSave: (input: PersonInput) => void
  onClose: () => void
  onCreateTag: (name: string) => Tag | null
  /** Criar tag pelo formulário conta como "Gerenciar Tags". */
  canCreateTags: boolean
  onManageClients?: () => void
  /** Enviar, trocar ou remover a imagem exige permissão (a mesma de cadastrar pessoas). */
  canChangeImage?: boolean
}

export default function PersonModal({ person, clients, cities, tags, onSave, onClose, onCreateTag, canCreateTags, onManageClients, canChangeImage = true }: Props) {
  const [clientId, setClientId] = useState(person?.clientId ?? '')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [q, setQ] = useState('')
  const [tagIds, setTagIds] = useState<string[]>(person?.tagIds ?? [])
  const [notes, setNotes] = useState(person?.notes ?? '')
  const [newTag, setNewTag] = useState('')
  const [error, setError] = useState('')
  const [image, setImage] = useState<ImageState>(() => {
    const src = person && imageSources(person)
    return src ? { kind: 'existing', thumb: src.thumb, full: src.full, cloud: person?.image, legacyId: person?.image ? undefined : person?.imageId } : null
  })
  const [progress, setProgress] = useState<number | null>(null)
  const [imgBusy, setImgBusy] = useState(false)
  const [imgError, setImgError] = useState('')
  const [saving, setSaving] = useState(false)
  const imageRef = useRef(image)
  imageRef.current = image
  useEffect(() => () => { if (imageRef.current?.kind === 'new') URL.revokeObjectURL(imageRef.current.previewUrl) }, [])

  const applyImage = async (blob: Blob, source: 'file' | 'clipboard') => {
    if (!canChangeImage) return
    setImgError(''); setImgBusy(true)
    try {
      const processed = await processImage(blob, source)
      const previewUrl = URL.createObjectURL(processed.full)
      setImage((prev) => { if (prev?.kind === 'new') URL.revokeObjectURL(prev.previewUrl); return { kind: 'new', processed, previewUrl } })
    } catch (e) {
      setImgError(e instanceof ImageError ? e.message : 'Não foi possível carregar a imagem.')
    } finally {
      setImgBusy(false)
    }
  }
  useImagePaste((blob) => void applyImage(blob, 'clipboard'), canChangeImage)
  const removeImage = () => {
    if (!canChangeImage) return
    setImgError('')
    setImage((prev) => { if (prev?.kind === 'new') URL.revokeObjectURL(prev.previewUrl); return null })
  }

  const cityOf = (c: Client) => cities.find((x) => x.id === c.cityId)
  const client = clients.find((c) => c.id === clientId)
  const city = client ? cityOf(client) : undefined

  const matches = useMemo(() => {
    const nq = q.trim().toLocaleLowerCase('pt-BR')
    return clients
      .filter((c) => !nq || c.name.toLocaleLowerCase('pt-BR').includes(nq) || (cityOf(c)?.name ?? '').toLocaleLowerCase('pt-BR').includes(nq))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  }, [clients, cities, q]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id: string) => setTagIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))
  const addTag = () => {
    if (!canCreateTags || !newTag.trim()) return
    const t = onCreateTag(newTag)
    if (!t) return
    setTagIds((ids) => (ids.includes(t.id) ? ids : [...ids, t.id]))
    setNewTag('')
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!client || saving) return client ? undefined : setError('Selecione um cliente.')
    setSaving(true)
    try {
      // A imagem só é enviada à nuvem ao salvar (cancelar o formulário não envia nada). Se o envio falhar,
      // nada é gravado no cadastro: o formulário continua aberto para tentar de novo.
      let cloud: CloudImage | null = null
      let legacyId: string | null = null
      if (image?.kind === 'existing') { cloud = image.cloud ?? null; legacyId = image.legacyId ?? null }
      else if (image?.kind === 'new') { setProgress(0); cloud = await uploadImage(image.processed, client.id, setProgress) }
      onSave({ clientId: client.id, tagIds, notes, image: cloud, imageId: legacyId })
    } catch (err) {
      setImgError(err instanceof ImageError ? err.message : 'Não foi possível salvar a imagem.')
      setProgress(null)
      setSaving(false)
    }
  }

  return (
    <Modal title={person ? 'Editar item' : 'Adicionar pessoa'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="relative">
          <span className="mb-1 block text-xs font-medium text-slate-600">Cliente *</span>
          <button type="button" onClick={() => setPickerOpen((o) => !o)}
            className={`${inputCls} flex items-center justify-between text-left ${client ? '' : 'text-slate-400'}`}>
            <span className="truncate">{client ? client.name : 'Selecione um cliente cadastrado'}</span>
            <ChevronDown size={16} className="text-slate-400" />
          </button>
          {pickerOpen && (
            <div className="pop absolute left-0 right-0 z-10 mt-1 rounded-xl border border-slate-200 bg-white p-2 shadow-panel">
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-3 text-slate-400" />
                <input autoFocus className={`${inputCls} h-9 pl-8`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar cliente ou cidade" />
              </div>
              <ul className="mt-1 max-h-48 overflow-y-auto">
                {matches.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => { setClientId(c.id); setPickerOpen(false); setQ(''); setError('') }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] transition hover:bg-slate-100 ${c.id === clientId ? 'bg-slate-100' : ''}`}>
                      <span className="truncate font-medium text-slate-700">{c.name}</span>
                      <span className="ml-2 shrink-0 text-xs text-slate-400">{cityOf(c)?.name}</span>
                    </button>
                  </li>
                ))}
                {matches.length === 0 && <li className="px-2.5 py-3 text-center text-xs text-slate-400">Nenhum cliente encontrado.</li>}
              </ul>
            </div>
          )}
          {clients.length === 0 && onManageClients && (
            <button type="button" onClick={onManageClients} className="mt-1.5 flex items-center gap-1 text-xs text-[#ff6d5a] hover:underline"><Users size={13} /> Nenhum cliente cadastrado — cadastrar agora</button>
          )}
          {error && <span className="mt-1 block text-xs text-red-500">{error}</span>}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Nome</span>
            <input className={inputCls} value={client?.name ?? ''} disabled placeholder="Preenchido pelo cliente" /></label>
          <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Cidade</span>
            <input className={inputCls} value={city?.name ?? ''} disabled placeholder="Preenchida pelo cliente" /></label>
        </div>
        {city ? (
          <p className="-mt-2 flex items-center gap-1.5 text-xs text-slate-400"><CalendarDays size={12} />{weekdaysText(city.weekdays)} · Para mudar a cidade, edite o cadastro do cliente.</p>
        ) : null}

        <ImageField image={image} busy={imgBusy} error={imgError} progress={progress} readOnly={!canChangeImage} onFile={(f) => void applyImage(f, 'file')} onRemove={removeImage} />

        <div>
          <span className="mb-1.5 block text-xs font-medium text-slate-600">Tags</span>
          <div className="flex flex-wrap gap-1.5">
            {tags.map((t) => <TagChip key={t.id} tag={t} active={tagIds.includes(t.id)} onClick={() => toggle(t.id)} />)}
            {tags.length === 0 && <span className="text-xs text-slate-400">Nenhuma tag criada ainda.</span>}
          </div>
          {canCreateTags && (
          <div className="mt-2 flex gap-2">
              <input className={`${inputCls} h-9`} value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="Nova tag"
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag() } }} />
              <button type="button" onClick={addTag} className="flex h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-[13px] text-slate-600 transition hover:bg-slate-50"><Plus size={14} /> Criar</button>
            </div>
          )}
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-600">Observações (opcional)</span>
          <textarea className={`${inputCls} h-20 resize-none py-2`} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={ghostBtn}>Cancelar</button>
          <button type="submit" disabled={saving || imgBusy} className={primaryBtn}>{person ? 'Salvar alterações' : 'Adicionar'}</button>
        </div>
      </form>
    </Modal>
  )
}
