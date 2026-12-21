import { expect } from 'chai'
import { stub } from 'sinon'
import { CosmosClient, Item } from '@azure/cosmos'
import { BoosterConfig } from '@boostercloud/framework-types'
import { bindCosmos } from '../../src/helpers/cosmos-auth-diagnostics'
import { deleteReadModel } from '../../src/library/read-model-adapter'
import { createMockReadModel } from './read-model-helper'

describe('Cosmos authentication diagnostics', () => {
  let client: CosmosClient
  beforeEach(() => {
    client = new CosmosClient({
      endpoint: 'https://example.documents.azure.com:443/',
      key: 'c3ludGhldGlj',
      connectionPolicy: { enableBackgroundEndpointRefreshing: false },
    })
  })
  afterEach(() => client.dispose())

  it('does not swallow authorization failures as missing read models', async () => {
    const failure = { code: 403 }
    const remove = stub(Item.prototype, 'delete').rejects(failure)
    const log = stub(console, 'error')
    try {
      let thrown: unknown
      try {
        await bindCosmos(deleteReadModel, client, { COSMOSDB_ENDPOINT: 'https://example/' })(
          new BoosterConfig('test'),
          'Order',
          createMockReadModel()
        )
      } catch (error) {
        thrown = error
      }
      expect(thrown).to.equal(failure)
      expect(log.calledOnce).to.equal(true)
    } finally {
      remove.restore()
      log.restore()
    }
  })

  for (const failure of [
    { code: 403, message: 'do not log raw response' },
    { statusCode: 401, message: 'do not log raw response' },
    { name: 'CredentialUnavailableError', message: 'do not log raw credential error' },
    { name: 'AggregateAuthenticationError', message: 'do not log raw credential error' },
  ]) {
    it(`logs actionable context and preserves ${JSON.stringify(failure)} without key fallback`, async () => {
      const log = stub(console, 'error')
      const operation = stub().rejects(failure)
      try {
        const run = bindCosmos(operation, client, {
          COSMOSDB_ENDPOINT: 'https://example.documents.azure.com:443/',
          COSMOSDB_CREDENTIAL_TYPE: 'managedIdentity',
          COSMOSDB_MANAGED_IDENTITY_CLIENT_ID: 'test-identity',
          get COSMOSDB_CONNECTION_STRING(): string {
            throw new Error('Keys must never be read')
          },
        })
        let thrown: unknown
        try {
          await run()
        } catch (error) {
          thrown = error
        }
        expect(thrown).to.equal(failure)
        expect(operation.calledOnceWithExactly(client)).to.equal(true)
        const output = JSON.stringify(log.firstCall.args)
        expect(output).to.contain('test-identity')
        expect(output).to.contain('https://example.documents.azure.com')
        expect(output).to.contain('Data Contributor')
        expect(output).not.to.contain(failure.message)
      } finally {
        log.restore()
      }
    })
  }

  it('does not reclassify unrelated failures or key-mode errors and preserves success', async () => {
    const log = stub(console, 'error')
    try {
      const success = bindCosmos(async (_client, value: string) => value, client, {})
      expect(await success('result')).to.equal('result')
      for (const [environment, failure] of [
        [{ COSMOSDB_ENDPOINT: 'https://example/' }, { code: 429 }],
        [{}, { code: 403 }],
      ] as const) {
        let thrown: unknown
        try {
          await bindCosmos(
            async () => {
              throw failure
            },
            client,
            environment
          )()
        } catch (error) {
          thrown = error
        }
        expect(thrown).to.equal(failure)
      }
      expect(log.called).to.equal(false)
    } finally {
      log.restore()
    }
  })

  it('keeps the original error when the endpoint cannot be parsed', async () => {
    const log = stub(console, 'error')
    const failure = { code: 403 }
    try {
      let thrown: unknown
      try {
        await bindCosmos(stub().rejects(failure), client, {
          COSMOSDB_ENDPOINT: 'not a url',
          COSMOSDB_MANAGED_IDENTITY_CLIENT_ID: '  ',
        })()
      } catch (error) {
        thrown = error
      }
      expect(thrown).to.equal(failure)
      const output = JSON.stringify(log.firstCall.args)
      expect(output).to.contain('<invalid COSMOSDB_ENDPOINT>')
      expect(output).to.contain('developer/default chain')
    } finally {
      log.restore()
    }
  })
})
