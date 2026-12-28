import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Attributes from '../attributes.vue'
import AttributesViewModel from '@supermapgis/iclient-components-core/mapboxgl/src/AttributesViewModel'
import getFeatures from '@supermapgis/iclient-components-core/core/utils/get-features'

vi.mock('@supermapgis/iclient-components-core/core/utils/get-features', () => ({ default: vi.fn() }))
vi.mock('@supermapgis/iclient-components-core/core/utils/iServerRestService', () => ({ default: class {} }))
vi.mock('@supermapgis/iclient-components-core/core/utils/statistics', () => ({ statisticsFeatures: vi.fn() }))
vi.mock('@supermapgis/common/hooks/index.common', async () => {
  const { useVmProps } = await import('@supermapgis/common/hooks/useVmProps')
  return {
    useVmProps,
    useLocale: () => ({ t: (key: string) => key }),
    useTheme: () => ({ textColorStyle: {}, gisControlBgStyle: {} }),
    useMapGetter: () => ({ setViewModel: vi.fn() })
  }
})

const collection = (name: string) => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: { name }, geometry: null }]
})
const dataset = (name: string) => ({ type: 'geoJSON', geoJSON: collection(name) })
const passthrough = { template: '<div><slot /></div>' }
const tableStub = {
  name: 'SmTable',
  props: ['dataSource', 'pagination', 'rowSelection'],
  template: '<div />'
}
const mountAttributes = (props = {}) => shallowMount(Attributes, {
  props: { dataset: dataset('before'), ...props },
  global: {
    stubs: {
      SmDropdown: { template: '<div><slot /><slot name="overlay" /></div>' },
      SmMenu: passthrough,
      SmMenuItem: passthrough,
      SmSubMenu: passthrough,
      SmTable: tableStub
    }
  }
})
const clickRefresh = (wrapper: ReturnType<typeof mountAttributes>) => {
  const button = wrapper.findAll('div').find(item =>
    item.element.children.length === 0 && item.text() === 'attributes.refreshData'
  )
  expect(button).toBeDefined()
  return button!.trigger('click')
}
const table = (wrapper: ReturnType<typeof mountAttributes>) => wrapper.findComponent(tableStub)

enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.mocked(getFeatures).mockReset().mockImplementation(async options => {
    const geoJSON = options.geoJSON ?? collection('server')
    return { features: geoJSON.features, totalCount: geoJSON.features.length }
  })
})
afterEach(() => vi.restoreAllMocks())

describe('attributes refresh', () => {
  it('refreshes the current data, emits the event and renders the replacement dataset', async () => {
    const onRefreshData = vi.fn()
    const refresh = vi.spyOn(AttributesViewModel.prototype, 'refresh')
    const setDataset = vi.spyOn(AttributesViewModel.prototype, 'setDataset')
    const wrapper = mountAttributes({ onRefreshData })
    await flushPromises()
    expect(table(wrapper).props('dataSource')[0].name).toBe('before')
    table(wrapper).props('rowSelection').onChange([0])
    await wrapper.vm.$nextTick()
    table(wrapper).props('pagination').current = 3
    vi.mocked(getFeatures).mockClear()

    await clickRefresh(wrapper)

    expect(onRefreshData).toHaveBeenCalledOnce()
    expect(wrapper.emitted('refresh-data')).toHaveLength(1)
    expect(refresh).toHaveBeenCalledExactlyOnceWith()
    expect(getFeatures).toHaveBeenCalledOnce()
    await flushPromises()
    expect(table(wrapper).props('pagination').current).toBe(1)
    expect(table(wrapper).props('rowSelection').selectedRowKeys).toEqual([])
    expect(table(wrapper).props('dataSource')[0].name).toBe('before')

    // 数据源重载期间绑定值暂时为空，返回结果后替换为新的 GeoJSON。
    await wrapper.setProps({ dataset: { type: 'geoJSON', geoJSON: undefined } })
    await flushPromises()
    expect(table(wrapper).props('dataSource')).toEqual([])

    const updatedDataset = dataset('after')
    await wrapper.setProps({ dataset: updatedDataset })
    await flushPromises()

    expect(setDataset).toHaveBeenCalledWith(updatedDataset)
    expect(table(wrapper).props('dataSource')[0].name).toBe('after')
  })

  it('reloads a standalone URL dataset directly when no parent handles refresh', async () => {
    const refresh = vi.spyOn(AttributesViewModel.prototype, 'refresh')
    const urlDataset = { type: 'iServer', url: 'https://example.com/service-a' }
    const wrapper = mountAttributes({ dataset: urlDataset })
    await flushPromises()
    vi.mocked(getFeatures).mockClear()
    vi.mocked(getFeatures).mockResolvedValueOnce({ features: collection('edited').features, totalCount: 1 })

    await clickRefresh(wrapper)
    await flushPromises()

    expect(refresh).toHaveBeenCalledWith()
    expect(getFeatures).toHaveBeenCalledOnce()
    expect(getFeatures).toHaveBeenCalledWith(expect.objectContaining(urlDataset))
    expect(wrapper.emitted('refresh-data')).toHaveLength(1)
    expect(table(wrapper).props('dataSource')[0].name).toBe('edited')
  })

  it('refreshes and emits with listeners added and removed after mounting', async () => {
    const wrapper = mountAttributes()
    await flushPromises()
    const onRefreshData = vi.fn()
    await wrapper.setProps({ onRefreshData })
    vi.mocked(getFeatures).mockClear()
    await clickRefresh(wrapper)
    expect(onRefreshData).toHaveBeenCalledOnce()
    expect(getFeatures).toHaveBeenCalledOnce()
    expect(wrapper.emitted('refresh-data')).toHaveLength(1)

    await wrapper.setProps({ onRefreshData: undefined })
    await clickRefresh(wrapper)
    await flushPromises()
    expect(getFeatures).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('refresh-data')).toHaveLength(2)
    expect(onRefreshData).toHaveBeenCalledOnce()
  })

  it('accepts the kebab-case listener prop used by render functions', async () => {
    const onRefreshData = vi.fn()
    const wrapper = mountAttributes({ 'onRefresh-data': onRefreshData })
    await flushPromises()
    vi.mocked(getFeatures).mockClear()
    await clickRefresh(wrapper)
    expect(onRefreshData).toHaveBeenCalledOnce()
    expect(getFeatures).toHaveBeenCalledOnce()
    expect(wrapper.emitted('refresh-data')).toHaveLength(1)
  })

  it('renders an empty result after a parent refresh', async () => {
    const wrapper = mountAttributes({ onRefreshData: vi.fn() })
    await flushPromises()
    await clickRefresh(wrapper)
    await wrapper.setProps({ dataset: { type: 'geoJSON', geoJSON: { type: 'FeatureCollection', features: [] } } })
    await flushPromises()
    expect(table(wrapper).props('dataSource')).toEqual([])
    expect(table(wrapper).props('pagination').total).toBe(0)
  })
})
