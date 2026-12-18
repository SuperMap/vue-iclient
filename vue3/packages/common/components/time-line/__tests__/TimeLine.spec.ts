import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { dispatchAction } = vi.hoisted(() => ({ dispatchAction: vi.fn() }))

// jsdom 没有 Canvas，渲染交给桩组件；用例只验证传入 ECharts 的配置与组件交互链路。
vi.mock('vue-echarts', () => ({
  default: defineComponent({
    name: 'VChart',
    props: {
      option: { type: Object, default: () => ({}) }
    },
    setup(_, { expose }) {
      expose({ chart: { dispatchAction } })
      return () => h('div', { class: 'sm-v-chart-stub' })
    }
  })
}))

import TimeLine from '../time-line.vue'

const timestamps = [1599810915, 1599810920, 1599810925]

const getTimeline = (wrapper: ReturnType<typeof mount>) =>
  (wrapper.findComponent({ name: 'VChart' }).props('option') as any).baseOption.timeline

describe('SmTimeLine', () => {
  afterEach(() => {
    dispatchAction.mockClear()
    vi.useRealTimers()
  })

  it('renders the shared time line root and forwards axis layout props', () => {
    const wrapper = mount(TimeLine, {
      props: {
        data: timestamps,
        currentIndex: 1,
        autoPlay: true,
        playInterval: 5000,
        left: 35,
        right: 30,
        top: 10,
        bottom: 10
      }
    })

    expect(wrapper.find('.sm-component-time-line').exists()).toBe(true)
    const timeline = getTimeline(wrapper)
    expect(timeline.axisType).toBe('category')
    expect(timeline.data).toEqual(timestamps)
    expect(timeline.currentIndex).toBe(1)
    expect(timeline.autoPlay).toBe(true)
    expect(timeline.playInterval).toBe(5000)
    expect(timeline.loop).toBe(true)
    expect([timeline.left, timeline.right, timeline.top, timeline.bottom]).toEqual([35, 30, 10, 10])
    wrapper.unmount()
  })

  it('keeps MapDashboard dot sizes and animated checkpoint enlargement', () => {
    const wrapper = mount(TimeLine, { props: { data: timestamps } })

    const timeline = getTimeline(wrapper)
    // ECharts 6 默认 12px 普通点 / 15px 当前点，与 MD 的 ECharts 4（10px / 13px）不一致。
    expect(timeline.symbol).toBe('circle')
    expect(timeline.symbolSize).toBe(10)
    expect(timeline.itemStyle.itemSize).toBe(10)
    expect(timeline.checkpointStyle).toMatchObject({
      symbolSize: 13,
      animation: true,
      animationDuration: 300,
      animationEasing: 'quinticInOut'
    })
    wrapper.unmount()
  })

  it('keeps passed points hollow instead of ECharts 6 solid progress dots', () => {
    const wrapper = mount(TimeLine, {
      props: { data: timestamps, lineStyle: { color: '#8C8C8C', width: 3, type: 'solid' } }
    })

    const timeline = getTimeline(wrapper)
    expect(timeline.progress.itemStyle).toMatchObject(timeline.itemStyle)
    expect(timeline.progress.lineStyle).toMatchObject(timeline.lineStyle)
    expect(timeline.progress.lineStyle.color).toBe('#8C8C8C')
    expect(timeline.progress.label.color).toBe(timeline.label.color)
    wrapper.unmount()
  })

  it('allows the host to override the checkpoint size without losing the animation', () => {
    const wrapper = mount(TimeLine, {
      props: { data: timestamps, checkpointStyle: { symbolSize: 18 } }
    })

    expect(getTimeline(wrapper).checkpointStyle).toMatchObject({
      symbolSize: 18,
      animation: true,
      animationDuration: 300
    })
    wrapper.unmount()
  })

  it('formats axis labels with the MapDashboard formatter string', () => {
    const wrapper = mount(TimeLine, {
      props: { data: timestamps, formatter: 'MM-DD HH:mm:ss' }
    })

    const label = getTimeline(wrapper).label
    expect(label.formatter(timestamps[0], 0)).toBe('09-11 15:55:15')
    expect(label.formatter(timestamps[2], 2)).toBe('09-11 15:55:25')
    wrapper.unmount()
  })

  it('keeps the tooltip 16px above the hovered point and appends it to the body', () => {
    const wrapper = mount(TimeLine, { props: { data: timestamps } })
    const option = wrapper.findComponent({ name: 'VChart' }).props('option') as any
    const position = option.tooltip.position

    expect(option.tooltip.appendToBody).toBe(true)

    expect(position([120, 10], null, null, null, { contentSize: [100, 30] })).toEqual([70, -36])
    expect(position([120, 60], null, null, null, { contentSize: [100, 30] })).toEqual([70, 14])
    wrapper.unmount()
  })
  it('prefers item labels and keeps them in the tooltip for custom data', () => {
    const data = [
      { label: '3月15日数据', value: '2020-03-15' },
      { label: '4月1日数据', value: '2020-04-01' }
    ]
    const wrapper = mount(TimeLine, { props: { data } })

    const timeline = getTimeline(wrapper)
    expect(timeline.label.formatter('2020-03-15', 0)).toBe('3月15日数据')
    // ECharts 6 会把 data 项的 label 当标签配置解析，字符串标签只能留在提示框里。
    expect(timeline.data[0]).not.toHaveProperty('label')
    expect(timeline.data[0].value).toBe('2020-03-15')
    expect(timeline.data[0].tooltip.formatter()).toBe('3月15日数据')
    wrapper.unmount()
  })

  it('keeps the host label formatter callback working', () => {
    const formatter = vi.fn((value: string) => `${value}!`)
    const wrapper = mount(TimeLine, {
      props: { data: ['三月', '四月'], label: { formatter } }
    })

    expect(getTimeline(wrapper).label.formatter('三月', 0)).toBe('三月!')
    expect(formatter).toHaveBeenCalledWith('三月', 0)
    wrapper.unmount()
  })

  it('derives label, axis and checkpoint colors from the host theme', () => {
    const wrapper = mount(TimeLine, {
      props: { data: timestamps, textColor: '#91A4C4', colorGroup: ['#CB7C3F'] }
    })

    const timeline = getTimeline(wrapper)
    expect(timeline.label.color).toBe('#91A4C4')
    expect(timeline.checkpointStyle).toMatchObject({ color: '#CB7C3F', borderColor: '#91A4C4' })
    // 轴向线跟随文字色 0.45 透明度，与 MapDashboard 主题映射一致。
    expect(timeline.lineStyle.color).not.toBe('#91A4C4')
    expect(timeline.lineStyle.color).toMatch(/^rgba\(/)
    // 轴点沿用 Vue2 的 emptyCircle：不透明底色填充 + 主题色描边，高亮态交换填充与描边。
    expect(timeline.itemStyle).toMatchObject({ color: '#fff', borderColor: '#CB7C3F' })
    expect(timeline.emphasis.itemStyle).toMatchObject({ color: '#CB7C3F', borderColor: '#fff' })
    wrapper.unmount()
  })

  it('fills dots with an opaque color so the rail never shows through', () => {
    const wrapper = mount(TimeLine, {
      props: { data: timestamps, textColor: 'rgba(255, 255, 255, 0.65)' }
    })

    const timeline = getTimeline(wrapper)
    // 主题文字色带 0.65 透明度，直接当填充会让横向轨道线透出圆点（看起来像被横线贯穿）。
    expect(timeline.itemStyle.color).toBe('#fff')
    expect(timeline.progress.itemStyle.color).toBe('#fff')
    // 描边和标签仍沿用带透明度的文字色，保持主题观感。
    expect(timeline.checkpointStyle.borderColor).toBe('rgba(255, 255, 255, 0.65)')
    expect(timeline.label.color).toBe('rgba(255, 255, 255, 0.65)')
    wrapper.unmount()
  })

  it('keeps explicit colors and falls back to the theme after clearing them', async () => {
    const wrapper = mount(TimeLine, {
      props: {
        data: timestamps,
        textColor: '#91A4C4',
        lineStyle: { color: '#8C8C8C', width: 2, type: 'solid' },
        checkpointStyle: { color: '#CB7C3F', borderColor: '#fff' }
      }
    })

    let timeline = getTimeline(wrapper)
    expect(timeline.lineStyle).toMatchObject({ color: '#8C8C8C', width: 2, type: 'solid' })
    expect(timeline.checkpointStyle).toMatchObject({ color: '#CB7C3F', borderColor: '#fff' })

    await wrapper.setProps({ lineStyle: { color: '', width: 2, type: 'solid' } })
    timeline = getTimeline(wrapper)
    expect(timeline.lineStyle.color).toMatch(/^rgba\(/)
    wrapper.unmount()
  })

  it('exposes timeline events and drags the play state into the chart', async () => {
    const wrapper = mount(TimeLine, { props: { data: timestamps } })
    const chart = wrapper.findComponent({ name: 'VChart' })

    chart.vm.$emit('timelinechanged', { currentIndex: 1 })
    expect(wrapper.emitted('timelinechanged')?.[0]).toEqual([{ currentIndex: 1 }])

    chart.vm.$emit('timelineplaychanged', { playState: true })
    expect(wrapper.emitted('timelineplaychanged')?.[0]).toEqual([{ playState: true }])

    ;(wrapper.vm as any).setPlayState(false)
    expect(dispatchAction).toHaveBeenCalledWith({ type: 'timelinePlayChange', playState: false })
    wrapper.unmount()
  })

  it('pauses playback while the host has not finished loading', async () => {
    vi.useFakeTimers()
    const wrapper = mount(TimeLine, { props: { data: timestamps, nextEnable: true } })
    const chart = wrapper.findComponent({ name: 'VChart' })

    chart.vm.$emit('timelineplaychanged', { playState: true })
    chart.vm.$emit('timelinechanged', { currentIndex: 0 })
    expect(dispatchAction).toHaveBeenCalledWith({ type: 'timelinePlayChange', playState: false })

    vi.advanceTimersByTime(200)
    expect(dispatchAction).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('does not schedule the loading poller when nextEnable is not specified', () => {
    vi.useFakeTimers()
    const wrapper = mount(TimeLine, { props: { data: timestamps } })
    wrapper.findComponent({ name: 'VChart' }).vm.$emit('timelinechanged', { currentIndex: 0 })

    vi.advanceTimersByTime(200)
    expect(dispatchAction).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('clears the pending poller when unmounted', async () => {
    vi.useFakeTimers()
    const wrapper = mount(TimeLine, { props: { data: timestamps, nextEnable: true } })
    const chart = wrapper.findComponent({ name: 'VChart' })

    chart.vm.$emit('timelineplaychanged', { playState: true })
    chart.vm.$emit('timelinechanged', { currentIndex: 0 })
    wrapper.unmount()

    dispatchAction.mockClear()
    vi.advanceTimersByTime(5000)
    expect(dispatchAction).not.toHaveBeenCalled()
  })

  it('renders an empty timeline without throwing when data is cleared', async () => {
    const wrapper = mount(TimeLine, { props: { data: timestamps } })
    await wrapper.setProps({ data: [] })

    expect(getTimeline(wrapper).data).toEqual([])
    expect(getTimeline(wrapper).label.formatter(undefined, 0)).toBe('')
    wrapper.unmount()
  })
})
