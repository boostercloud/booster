import { expect } from 'chai'
import { BoosterConfig } from '@boostercloud/framework-types'
import { resolveCosmosAuth, cosmosLeaseContainerNames } from '../../../src/infrastructure/helper/cosmos-auth-config'

describe('Cosmos authentication configuration', () => {
  it('keeps connection strings as the default', () => {
    const config = new BoosterConfig('test')
    expect(resolveCosmosAuth(config)).to.include({
      mode: 'connectionString',
      connection: 'COSMOSDB_CONNECTION_STRING',
      createLeaseContainerIfNotExists: true,
    })
  })

  it('selects managed identity and deterministic leases', () => {
    const config = new BoosterConfig('test')
    config.azureConfiguration.cosmos.authentication = { type: 'managedIdentity' }
    config.readModels.Test = {} as never
    expect(resolveCosmosAuth(config)).to.include({
      mode: 'managedIdentity',
      connection: 'COSMOSDB_IDENTITY',
      createLeaseContainerIfNotExists: false,
    })
    expect(cosmosLeaseContainerNames(config)).to.deep.equal(['leases', 'leases-Test'])
  })

  it('rejects endpoint overrides in connection-string mode', () => {
    const config = new BoosterConfig('test')
    config.env.COSMOSDB_ENDPOINT = 'https://example.documents.azure.com:443/'
    expect(() => resolveCosmosAuth(config)).to.throw('COSMOSDB_ENDPOINT')
  })
})
