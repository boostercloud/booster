import { expect } from '../expect'
import * as sinon from 'sinon'
import * as childProcess from 'child_process'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { verifyCosmosKeylessAcceptance } from '../../src/test-helper/cosmos-keyless-acceptance'

describe('Cosmos keyless acceptance gate (offline)', () => {
  const sandbox = sinon.createSandbox()
  const endpoint = 'https://test.documents.azure.com/'
  const options = { resourceGroupName: 'testazure', accountName: 'testazurecdba', endpoint }
  let cli: sinon.SinonStub
  let log: sinon.SinonStub
  let output: string
  let exitCode: number

  beforeEach(() => {
    output = JSON.stringify({ disableLocalAuth: true, documentEndpoint: endpoint })
    exitCode = 0
    log = sandbox.stub(console, 'log')
    cli = sandbox.stub(childProcess, 'execFile').callsFake((...args: unknown[]) => {
      const callback = args[3] as (error: Error | null, stdout: string, stderr: string) => void
      process.nextTick(() => {
        callback(
          exitCode ? new Error('private CLI diagnostics token=secret') : null,
          output,
          'private CLI diagnostics token=secret'
        )
      })
      return {} as childProcess.ChildProcess
    })
  })

  afterEach(() => sandbox.restore())

  it('queries only nonsecret ARM metadata and returns the verified endpoint', async () => {
    expect(await verifyCosmosKeylessAcceptance(options)).to.deep.equal({
      disableLocalAuth: true,
      documentEndpoint: endpoint,
    })
    expect(cli).to.have.been.calledOnceWithExactly(
      'az',
      [
        'cosmosdb',
        'show',
        '--resource-group',
        options.resourceGroupName,
        '--name',
        options.accountName,
        '--query',
        '{disableLocalAuth:disableLocalAuth,documentEndpoint:documentEndpoint}',
        '--output',
        'json',
        '--only-show-errors',
      ],
      { cwd: '.', encoding: 'utf8' },
      sinon.match.func
    )
    expect(log).not.to.have.been.called
  })

  it('normalizes endpoints before comparing them', async () => {
    expect(
      await verifyCosmosKeylessAcceptance({ ...options, endpoint: 'https://TEST.documents.azure.com:443' })
    ).to.have.property('documentEndpoint', endpoint)
  })

  for (const disableLocalAuth of [false, undefined, null, 'true', 'false', 1, {}, []]) {
    it(`fails closed when disableLocalAuth is ${JSON.stringify(disableLocalAuth)}`, async () => {
      output = JSON.stringify({ disableLocalAuth, documentEndpoint: endpoint })
      await expect(verifyCosmosKeylessAcceptance(options)).to.be.rejectedWith(
        'requires ARM disableLocalAuth === true; no settings were changed'
      )
      expect(cli).to.have.been.calledOnce
    })
  }

  for (const metadata of [null, [], true, 'private', 1]) {
    it(`rejects invalid metadata structure ${JSON.stringify(metadata)}`, async () => {
      output = JSON.stringify(metadata)
      await expect(verifyCosmosKeylessAcceptance(options)).to.be.rejectedWith('requires ARM disableLocalAuth === true')
    })
  }

  for (const documentEndpoint of [
    undefined,
    null,
    true,
    {},
    '',
    'http://test.documents.azure.com',
    'https://user:secret@test.documents.azure.com/?token=secret',
  ]) {
    it(`rejects missing or invalid documentEndpoint ${JSON.stringify(documentEndpoint)}`, async () => {
      output = JSON.stringify({ disableLocalAuth: true, documentEndpoint })
      await expect(verifyCosmosKeylessAcceptance(options)).to.be.rejectedWith(
        'Invalid Cosmos endpoint: expected an HTTPS account endpoint without credentials, path, or query'
      )
    })
  }

  it('rejects a different account endpoint', async () => {
    output = JSON.stringify({ disableLocalAuth: true, documentEndpoint: 'https://other.documents.azure.com/' })
    await expect(verifyCosmosKeylessAcceptance(options)).to.be.rejectedWith(
      'Cosmos ARM documentEndpoint does not match BOOSTER_AZURE_COSMOS_ENDPOINT.'
    )
  })

  for (const field of ['resourceGroupName', 'accountName'] as const) {
    for (const value of [
      '',
      '--help',
      'test;command',
      'test command',
      'test\ncommand',
      '$(command)',
      'test`command`',
      "test'command",
      'test/command',
      undefined,
      null,
    ]) {
      it(`rejects unsafe ${field} ${JSON.stringify(value)} before running any CLI`, async () => {
        await expect(
          verifyCosmosKeylessAcceptance({ ...options, [field]: value } as typeof options)
        ).to.be.rejectedWith(
          field === 'resourceGroupName' ? 'Invalid resource group name' : 'Invalid Cosmos account name'
        )
        expect(cli).not.to.have.been.called
      })
    }
  }

  it('requires a valid explicit endpoint before making any CLI call', async () => {
    await expect(verifyCosmosKeylessAcceptance({ ...options, endpoint: '' })).to.be.rejectedWith(
      'Invalid Cosmos endpoint'
    )
    expect(cli).not.to.have.been.called
  })

  for (const failure of ['cli', 'json', 'spawn']) {
    it(`sanitizes ${failure} failures while preserving useful remediation`, async () => {
      if (failure === 'cli') exitCode = 1
      if (failure === 'json') output = 'private malformed output token=secret'
      if (failure === 'spawn') cli.throws(new Error('private spawn error token=secret'))
      await expect(verifyCosmosKeylessAcceptance(options)).to.be.rejectedWith(
        'Unable to verify Cosmos ARM metadata. Check Azure CLI sign-in and account read permission.'
      )
      expect(log).not.to.have.been.called
    })
  }

  describe('existing-deployment entrypoint', () => {
    const integrationRoot = resolve(__dirname, '../../../framework-integration-tests')
    // Load the real preflight, with all CLI execution intercepted by the execFile stub above.
    const { cosmosKeylessPreflight } = require(resolve(
      integrationRoot,
      'integration/provider-specific/azure/cosmos-identity/preflight'
    )) as { cosmosKeylessPreflight: (env: NodeJS.ProcessEnv) => Promise<void> }
    const env = {
      BOOSTER_APP_SUFFIX: 'keyless',
      REGION: 'West Europe',
      BOOSTER_AZURE_COSMOS_ENDPOINT: endpoint,
    }

    it('checks the same account used by the existing Azure integration helper and warns about test data', async () => {
      await cosmosKeylessPreflight(env)
      expect(cli).to.have.been.calledOnce
      expect(cli.firstCall.args[1]).to.include.members(['mystorekeylessazurerg', 'mystorekeylessazurergcdba'])
      expect(log.firstCall.args[0]).to.contain('write application test data').and.to.contain('no deploy or nuke')
    })

    for (const variable of ['BOOSTER_APP_SUFFIX', 'REGION', 'BOOSTER_AZURE_COSMOS_ENDPOINT']) {
      for (const value of [undefined, '', ' ']) {
        it(`rejects ${variable}=${JSON.stringify(value)} without Azure calls`, async () => {
          await expect(cosmosKeylessPreflight({ ...env, [variable]: value })).to.be.rejected
          expect(cli).not.to.have.been.called
        })
      }
    }

    it('propagates a failed gate without announcing acceptance', async () => {
      output = JSON.stringify({ disableLocalAuth: false, documentEndpoint: endpoint })
      await expect(cosmosKeylessPreflight(env)).to.be.rejectedWith('requires ARM disableLocalAuth === true')
      expect(log).not.to.have.been.called
    })

    it('runs the gate before both existing live suites with managed identity, never deploy or nuke', () => {
      const scripts = JSON.parse(readFileSync(resolve(integrationRoot, 'package.json'), 'utf8')).scripts
      expect(scripts['integration/azure-cosmos-keyless-existing']).to.equal(
        'TS_NODE_PROJECT="./tsconfig.integration.json" ts-node integration/provider-specific/azure/cosmos-identity/preflight.ts && npm run integration/azure-managed-identity-existing'
      )
      const existing = scripts['integration/azure-managed-identity-existing']
      expect(existing).to.contain(
        '&& BOOSTER_AZURE_COSMOS_AUTH=managedIdentity npm run integration/azure-end-to-end && BOOSTER_AZURE_COSMOS_AUTH=managedIdentity npm run integration/azure-func'
      )
      for (const command of [
        scripts['integration/azure-cosmos-keyless-existing'],
        existing,
        scripts['integration/azure-end-to-end'],
        scripts['integration/azure-func'],
      ]) {
        expect(command).not.to.match(/integration\/azure-(?:deploy|nuke)\b|\bboost (?:deploy|nuke)\b/)
      }
      expect(scripts['integration/azure-end-to-end']).to.contain(
        'integration/provider-unaware/end-to-end/**/*.integration.ts'
      )
      expect(scripts['integration/azure-func']).to.contain(
        'integration/provider-unaware/functionality/**/*.integration.ts'
      )
    })
  })
})
