import { createApp, h, nextTick } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import { SmRangePicker } from '../RangePicker'

const hosts: HTMLElement[] = []

async function renderPicker(props: Record<string, any>, listeners: Record<string, (...args: any[]) => void> = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  hosts.push(host)
  const app = createApp({
    render() {
      return h(SmRangePicker, { ...props, ...listeners })
    }
  })
  app.mount(host)
  await nextTick()
  return {
    host,
    inputs: () => Array.from(host.querySelectorAll('input')) as HTMLInputElement[],
    unmount: () => app.unmount()
  }
}

function openPanel(host: HTMLElement) {
  const root = host.firstElementChild as HTMLElement
  const input = root.querySelector('input') as HTMLInputElement
  root.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  root.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  input.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  input.focus()
}

afterEach(() => {
  hosts.splice(0).forEach(host => host.remove())
})

describe('SmRangePicker', () => {
  it('keeps the Vue2 calendar prefix on the root element', async () => {
    const wrapper = await renderPicker({})
    expect(wrapper.host.firstElementChild?.className).toContain('sm-component-calendar-picker')
    wrapper.unmount()
  })

  it('derives the initial start and end from time data', async () => {
    const wrapper = await renderPicker({
      data: ['2020-01-20 00:00:00', '2020-01-21 00:00:00', '2020-01-22 00:00:00'],
      valueFormat: 'YYYY-MM-DD HH:mm:ss',
      format: 'YYYY-MM-DD'
    })
    const inputs = wrapper.inputs()
    expect(inputs.length).toBeGreaterThanOrEqual(2)
    expect(inputs[0]?.value).toBe('2020-01-20')
    expect(inputs[1]?.value).toBe('2020-01-22')
    wrapper.unmount()
  })

  it('uses the earliest and latest time-field values regardless of feature order', async () => {
    const wrapper = await renderPicker({
      data: [
        '2020-01-22 00:00:00',
        'not-a-time',
        '2020-01-20 00:00:00',
        '2020-01-21 00:00:00'
      ],
      valueFormat: 'YYYY-MM-DD HH:mm:ss',
      format: 'YYYY-MM-DD'
    })
    const inputs = wrapper.inputs()
    expect(inputs[0]?.value).toBe('2020-01-20')
    expect(inputs[1]?.value).toBe('2020-01-22')
    wrapper.unmount()
  })

  it('prefers an explicit value over the available time data', async () => {
    const wrapper = await renderPicker({
      value: ['2021-05-01', '2021-05-03'],
      data: ['2020-01-20', '2020-01-22'],
      format: 'YYYY-MM-DD'
    })
    const inputs = wrapper.inputs()
    expect(inputs[0]?.value).toBe('2021-05-01')
    expect(inputs[1]?.value).toBe('2021-05-03')
    wrapper.unmount()
  })

  it('enables time selection by default', async () => {
    const wrapper = await renderPicker({ format: 'YYYY-MM-DD HH:mm:ss' })
    openPanel(wrapper.host)
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(document.querySelectorAll('.sm-component-calendar-picker-time-panel').length).toBeGreaterThan(0)
    wrapper.unmount()
  })

  it('only allows date selection when showTime is false', async () => {
    const wrapper = await renderPicker({
      showTime: false,
      format: 'YYYY-MM-DD HH:mm:ss',
      valueFormat: 'YYYY-MM-DD HH:mm:ss',
      data: ['2020-01-20 01:02:03', '2020-01-22 04:05:06']
    })
    // 输入框只显示日期，不展示 00:00:00。
    const inputs = wrapper.inputs()
    expect(inputs[0]?.value).toBe('2020-01-20')
    expect(inputs[1]?.value).toBe('2020-01-22')
    openPanel(wrapper.host)
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(document.querySelectorAll('.sm-component-calendar-picker-time-panel').length).toBe(0)
    wrapper.unmount()
  })

  it('applies popupStyle to the dropdown', async () => {
    const wrapper = await renderPicker({
      popupStyle: { fontFamily: '微软雅黑', fontSize: 14, color: '#DFE8FF' }
    })
    openPanel(wrapper.host)
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 50))
    const dropdown = document.querySelector('.sm-component-calendar-picker-dropdown') as HTMLElement | null
    expect(dropdown?.style.fontSize).toBe('14px')
    expect(dropdown?.style.color).toBe('rgb(223, 232, 255)')
    wrapper.unmount()
  })

  it('emits change with both dates and formatted strings', async () => {
    let payload: any[] | undefined
    const wrapper = await renderPicker(
      { showTime: false, format: 'YYYY-MM-DD' },
      { onChange: (...args: any[]) => { payload = args } }
    )
    openPanel(wrapper.host)
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 50))
    const cells = Array.from(document.querySelectorAll('.sm-component-calendar-picker-cell')) as HTMLElement[]
    const start = cells.find(cell => cell.textContent?.trim() === '15' && !cell.className.includes('cell-end'))
    expect(start).toBeTruthy()
    start?.click()
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 50))
    const end = Array.from(document.querySelectorAll('.sm-component-calendar-picker-cell'))
      .find(cell => cell.textContent?.trim() === '20' && !cell.className.includes('cell-end')) as HTMLElement | undefined
    end?.click()
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(Array.isArray(payload)).toBe(true)
    expect(Array.isArray(payload?.[1])).toBe(true)
    wrapper.unmount()
  })
})
