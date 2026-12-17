import { expect } from 'chai'
import { createCosmosClient } from '../../src/helpers/cosmos-client'

describe('createCosmosClient', () => {
  it('never reads the connection string when an endpoint is configured', () => {
    for (const endpoint of ['https://example.documents.azure.com:443/', 'invalid']) {
      const environment = {
        COSMOSDB_ENDPOINT: endpoint,
        get COSMOSDB_CONNECTION_STRING(): string {
          throw new Error('Connection string must not be read')
        },
      }
      if (endpoint === 'invalid') {
        expect(() => createCosmosClient(environment)).to.throw('COSMOSDB_ENDPOINT')
      } else {
        const client = createCosmosClient(environment)
        expect(client).not.to.equal(undefined)
        client?.dispose()
      }
    }
  })

  it('does not initialize when Cosmos is unconfigured', () => {
    expect(createCosmosClient({})).to.equal(undefined)
  })

  it('rejects invalid endpoints without falling back to a connection string', () => {
    expect(() =>
      createCosmosClient({
        COSMOSDB_ENDPOINT: 'not-an-endpoint',
        COSMOSDB_CONNECTION_STRING: 'AccountEndpoint=https://example/;AccountKey=secret;',
      })
    ).to.throw('COSMOSDB_ENDPOINT')
  })

  it('rejects unsupported credential selectors', () => {
    expect(() =>
      createCosmosClient({
        COSMOSDB_ENDPOINT: 'https://example.documents.azure.com:443/',
        COSMOSDB_CREDENTIAL_TYPE: 'unsupported',
      })
    ).to.throw('COSMOSDB_CREDENTIAL_TYPE')
  })

  it('constructs DefaultAzureCredential for endpoint authentication', () => {
    const client = createCosmosClient({
      COSMOSDB_ENDPOINT: 'https://example.documents.azure.com:443/',
      COSMOSDB_CREDENTIAL_TYPE: 'defaultAzure',
      COSMOSDB_MANAGED_IDENTITY_CLIENT_ID: 'uami-client-id',
      COSMOSDB_MAX_RETRIES: '4',
    }) as any
    const options = client.clientContext.cosmosClientOptions
    expect(options.endpoint).to.equal('https://example.documents.azure.com:443/')
    expect(options.connectionString).to.equal(undefined)
    expect(options.aadCredentials.constructor.name).to.equal('DefaultAzureCredential')
    expect(client.clientContext.connectionPolicy.retryOptions.maxRetryAttemptCount).to.equal(4)
    client.dispose()
  })

  for (const clientId of [undefined, 'cosmos-client-id']) {
    it(`selects the ${clientId ? 'user' : 'system'} identity regardless of AZURE_CLIENT_ID`, () => {
      const before = process.env.AZURE_CLIENT_ID
      process.env.AZURE_CLIENT_ID = 'unrelated-client-id'
      try {
        const client = createCosmosClient({
          COSMOSDB_ENDPOINT: 'https://example.documents.azure.com:443/',
          COSMOSDB_CREDENTIAL_TYPE: 'managedIdentity',
          ...(clientId && { COSMOSDB_MANAGED_IDENTITY_CLIENT_ID: clientId }),
        }) as any
        const credential = client.clientContext.cosmosClientOptions.aadCredentials
        expect(credential.constructor.name).to.equal('ManagedIdentityCredential')
        expect(credential.clientId).to.equal(clientId)
        expect(process.env.AZURE_CLIENT_ID).to.equal('unrelated-client-id')
        client.dispose()
      } finally {
        if (before === undefined) delete process.env.AZURE_CLIENT_ID
        else process.env.AZURE_CLIENT_ID = before
      }
    })
  }
})
