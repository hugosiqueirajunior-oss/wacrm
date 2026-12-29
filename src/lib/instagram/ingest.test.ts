import { describe, expect, it, vi } from 'vitest'
import { ingestInstagramEvent, type InstagramConfigRow } from './ingest'

const config: InstagramConfigRow = {
  id: 'c1', account_id: 'a1', user_id: 'u1',
  instagram_user_id: '17841400987874717', username: 'hugoalmeida_j',
  access_token: 'x', status: 'connected',
}

describe('ingestInstagramEvent own activity', () => {
  it('ignores own comments by username', async () => {
    const db = { from: vi.fn(() => { throw new Error('db should not be touched') }) }
    const result = await ingestInstagramEvent(db as never, config, {
      kind: 'comment', instagramAccountId: config.instagram_user_id,
      commentId: '1', mediaId: 'm', parentCommentId: null,
      senderId: 'other-id-format', username: 'hugoalmeida_j',
      text: 'hire me', timestamp: new Date().toISOString(),
    })
    expect(result.inserted).toBe(false)
  })
})
