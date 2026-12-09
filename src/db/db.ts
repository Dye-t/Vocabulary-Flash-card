import Dexie, { type EntityTable } from 'dexie'
import type { Card, ReviewLog } from '../types'

export class FlashcardDB extends Dexie {
  cards!: EntityTable<Card, 'id'>
  reviewLogs!: EntityTable<ReviewLog, 'id'>

  constructor(name = 'toeic-flashcards') {
    super(name)
    this.version(1).stores({
      cards: 'id, wordKey, createdAt, updatedAt, *tags',
      reviewLogs: '++id, cardId, reviewedAt, [cardId+direction]',
    })
  }
}

export const db = new FlashcardDB()
