import type { AppUser, Permission, Permissions } from '../types'

/** Única lista de permissões do app (adicionar novas = acrescentar aqui). */
export const PERMISSIONS: { id: Permission; label: string; description: string }[] = [
  { id: 'addPerson', label: 'Adicionar Pessoa', description: 'Ver o botão "Adicionar pessoa" e cadastrar novos itens no canvas.' },
  { id: 'manageTags', label: 'Gerenciar Tags', description: 'Ver "Gerenciar tags", criar, editar e excluir tags (inclusive pelo formulário de pessoa).' },
  { id: 'changeStatus', label: 'Alterar Status dos Pedidos', description: 'Mudar o status entre Pendente, Produzindo e Pronto (menu do card e aba Pronto).' },
  { id: 'manageClients', label: 'Gerenciar Clientes', description: 'Abrir, criar, editar e excluir clientes.' },
  { id: 'manageCities', label: 'Gerenciar Cidades', description: 'Abrir, criar, editar e excluir cidades.' },
  { id: 'editOrders', label: 'Editar pedidos', description: 'Editar os dados dos pedidos existentes.' },
  { id: 'deleteOrders', label: 'Excluir pedidos', description: 'Excluir pedidos existentes.' }
]

export const noPermissions = (): Permissions => ({ addPerson: false, manageTags: false, changeStatus: false, manageClients: false, manageCities: false, editOrders: false, deleteOrders: false })
export const allPermissions = (): Permissions => ({ addPerson: true, manageTags: true, changeStatus: true, manageClients: true, manageCities: true, editOrders: true, deleteOrders: true })

/** Regra única: o administrador principal tem tudo; os demais, só o que foi concedido. */
export const userCan = (user: AppUser | null | undefined, permission: Permission): boolean =>
  !!user && (user.role === 'admin' || user.permissions?.[permission] === true)

export const roleLabel = (user: Pick<AppUser, 'role'>) => (user.role === 'admin' ? 'Administrador' : 'Usuário')
