export interface Tag { id: string; name: string; color: string }
export type ProductionStatus = 'pendente' | 'produzindo' | 'pronto'

/** Dia da semana da cidade: 1 = segunda ... 5 = sexta. */
export type Weekday = 1 | 2 | 3 | 4 | 5
/** weekdays: dias de carga da cidade (1 a 5, ordenados, sem repetição; ao menos um). */
export interface CityRecord { id: string; name: string; weekdays: Weekday[] }
export interface Client { id: string; name: string; cityId: string }
export type Permission = 'addPerson' | 'manageTags' | 'changeStatus' | 'manageClients' | 'manageCities' | 'editOrders' | 'deleteOrders'
export type Permissions = Record<Permission, boolean>
/** admin = administrador principal (acesso total, não editável); user = usuário comum (permissões individuais). */
export type UserRole = 'admin' | 'user'
export interface AppUser { id: string; name: string; username: string; password: string; role: UserRole; permissions: Permissions }
/** createdAt: instante real do cadastro (ms), gravado uma vez e nunca alterado na edição.
 *  finishedAt: instante (ms) em que virou "pronto"; campo separado, removido ao reabrir e regravado a cada nova finalização.
 *  name/city são copiados do cliente vinculado (clientId) para alimentar o grafo. */
export interface Person { id: string; name: string; city: string; tagIds: string[]; notes?: string; clientId?: string; imageId?: string; image?: CloudImage; createdAt?: number; finishedAt?: number; status?: ProductionStatus }
export interface Point { x: number; y: number }
export interface WorkflowData { people: Person[]; tags: Tag[]; positions: Record<string, Point>; clients: Client[]; cityRecords: CityRecord[] }
/** columns: uma coluna por nome distinto; dentro dela, itens repetidos em ordem de cadastro. */
export interface City { id: string; name: string; personIds: string[]; color: string; columns: string[][] }
export interface Relation { id: string; source: string; target: string; cityId: string }
export interface Graph { cities: City[]; relations: Relation[] }
/** Imagem no Cloudinary. O arquivo fica na nuvem; estes metadados ficam no cadastro. */
export interface CloudImage {
  id: string; publicId: string; url: string; format: string; bytes: number; width?: number; height?: number
  uploadedAt: number; ownerId: string; ownerType: 'cliente' | 'pessoa' | 'outro'
}
/** image: imagem na nuvem (null remove). imageId: imagem LOCAL antiga, ainda não migrada (legado). */
export interface PersonInput { clientId: string; tagIds: string[]; notes?: string; image?: CloudImage | null; imageId?: string | null }
export type Mode = 'pan' | 'select'
export interface FocusRequest { ids: string[]; select?: boolean; n: number }

export type PersonNodeData = { person: Person; tags: Tag[]; color: string }
/** cargo: 'active' = carga vigente; 'dim' = outra cidade enquanto há carga ativa no canvas. */
export type CityNodeData = { city: City; cargo: 'active' | 'dim' | 'none' }

/** Anexo global (DXF/DWG/PDF/ZIP). Não pertence a cliente, cidade nem pedido; vale por 60 min a partir de createdAt. */
export interface AttachmentInfo { id: string; name: string; ext: string; size: number; createdAt: number; expiresAt: number; storedName: string; uploadedBy?: string | null }

/** Chat local em rede (um computador é o servidor). Histórico do dia, apagado às 00:00. */
export interface ChatMessage { id: string; userId: string; userName: string; deviceId: string; text: string; ts: number }
export type ChatStatus = 'online' | 'connecting' | 'offline' | 'error'
export interface ChatState { mode: 'host' | 'client'; host: string; port: number; status: ChatStatus; error?: string; addresses: string[]; messages: ChatMessage[] }
export type ChatPush = { type: 'snapshot'; messages: ChatMessage[] } | { type: 'message'; message: ChatMessage } | { type: 'status'; status: ChatStatus; error?: string }
