import { createContext, useContext } from 'react'

export type DialogTarget = { mode: 'add'; initialWord?: string } | { mode: 'edit'; cardId: string }

export interface CardDialogApi {
  openAdd: (initialWord?: string) => void
  openEdit: (cardId: string) => void
}

export const CardDialogContext = createContext<CardDialogApi>({
  openAdd: () => {},
  openEdit: () => {},
})

export function useCardDialog(): CardDialogApi {
  return useContext(CardDialogContext)
}
