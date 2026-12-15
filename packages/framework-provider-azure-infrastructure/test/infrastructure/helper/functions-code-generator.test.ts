import { expect } from 'chai'
import { BoosterConfig } from '@boostercloud/framework-types'
import { FunctionsCodeGenerator } from '../../../src/infrastructure/helper/functions-code-generator'

describe('FunctionsCodeGenerator Cosmos identity bindings', () => {
  it('uses the identity connection and disables lease creation for subscription notifiers', () => {
    const config = new BoosterConfig('test')
    config.azureConfiguration.cosmos.authentication = { type: 'managedIdentity' }
    config.readModels.Order = {} as never

    const code = new FunctionsCodeGenerator(config).generateFunctionsCode()

    expect(code).to.contain("app.cosmosDB('Order-subscriptions-notifier'")
    expect(code).to.contain("connection: 'COSMOSDB_IDENTITY'")
    expect(code).to.contain('createLeaseContainerIfNotExists: false')
    expect(code).to.contain("leaseContainerName: 'leases'")
  })
})
