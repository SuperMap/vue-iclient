<template>
  <div class="sm-component-time-slider" dir="ltr" :style="[gisControlBgStyle, newThemeStyle]">
    <button class="sm-play-control sm-button sm-paused" :style="{ color, ...newThemeStyle }" @click="changePlayState">
      <i :class="['sm-icon-play', playState ? 'sm-components-icon-zanting' : 'sm-components-icon-bofang3']" />
    </button>
    <div class="sm-progress-control-wrapper" :style="lineStyleHeight">
      <div :class="['sm-progress-control', uniqueId]" :style="{ ...lineStyle, ...lineStyleHeight }"
        @click="handleMouseClick">
        <div class="sm-progress-holder">
          <div class="sm-load-progress" :style="{ width: sliderBarWidth }"></div>
          <div class="sm-mouse-display" :style="{ left: mouseLeft + 'px' }">
            <div v-show="mouseCurrent" class="sm-time-tooltip">
              <span class="sm-time-tooltip-content">{{ mouseCurrent }}</span>
            </div>
          </div>
          <div class="sm-play-progress sm-slider-bar" :style="{ ...playProgressStyle, width: sliderBarWidth }"></div>
          <div v-show="showLabel" class="sm-time-node" :style="newLabelStyle">
            <div class="sm-start-node">{{ startFormat }}</div>
            <div class="sm-end-node">{{ endFormat }}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import type {
  TimeSliderProps,
  TimeSliderEmits
} from './types';
import { timeSliderPropsDefault } from './types'
import { useTheme } from '@supermapgis/common/hooks/index.common'
import interact from 'interactjs';
import dayjs from 'dayjs';
import duration from 'dayjs/plugin/duration'
import { uniqueId as UniqueId } from 'lodash-es';

dayjs.extend(duration);

const props = withDefaults(defineProps<TimeSliderProps>(), timeSliderPropsDefault)
const emit = defineEmits(['timeplayerchanged', 'playing', 'pause', 'end', 'timeplayerplaychanged']) as unknown as TimeSliderEmits
const { textColorStyle, gisControlBgStyle, colorPrimary } = useTheme(props)

// 定义响应式数据
const mouseTime = ref<string | number>(0);
const mouseLeft = ref(0);
const currentTime = ref(0);
const playState = ref(false);
const sliderBarWidth = ref('0%');
const draggable = ref(false);
const updateInterval = ref<any>(null);
const rafIds_ = ref<Set<any>>(new Set());
const namedRafs_ = ref<any>();
const uniqueId = ref(UniqueId(`${'SmTimeSlider'.toLowerCase()}-`));
// 计算属性
const color = computed(() => colorPrimary.value);
const showLabel = computed(() => {
  if (!props.label || !Object.prototype.hasOwnProperty.call(props.label, 'show')) {
    return true;
  }
  return props.label.show;
});
const formatter = computed(() => props.formatter || (props.label || {}).formatter);
const newThemeStyle = computed(() => Object.assign(props.themeStyle || {}));
const newLabelStyle = computed(() => {
  const labelStyle = { color: textColorStyle, ...props.label };
  delete labelStyle.formatter;
  return Object.assign(labelStyle || {});
});
const isDataDuration = computed(() => !props.duration);
const startValue = computed(() => (isDataDuration.value ? props.data[0] : 0));
const endValue = computed(() => {
  if (!isDataDuration.value) {
    return props.duration;
  }
  const length = props.data.length;
  if (length < 1) {
    return '';
  }
  const end = props.data[length - 1];
  return end;
});
const startFormat = computed(() => {
  if (startValue.value === void 0) {
    return '';
  }
  return formatTime(startValue.value);
});
const endFormat = computed(() => formatTime(endValue.value));
const UPDATE_REFRESH_INTERVAL = computed(() => props.playInterval / 30);
const playbackRate = computed(() => {
  if (!isDataDuration.value) {
    return UPDATE_REFRESH_INTERVAL.value;
  }
  if (!props.data || props.data.length < 2) {
    return 0;
  }
  const length = props.data.length;
  const totalInterval = props.playInterval * (length - 1);
  const rate = dataDuration.value / (totalInterval / UPDATE_REFRESH_INTERVAL.value);
  return rate * 1000;
});
const mouseCurrent = computed(() => {
  if (isDataDuration.value && (!props.data || props.data.length === 0)) {
    return '';
  }
  if (isDataDuration.value) {
    // 数据模式 mouseTime 是距起点的秒偏移，叠加起点绝对毫秒时间戳。
    const start = toMillis(startValue.value);
    return formatTime(Number.isFinite(start) ? start + mouseTime.value * 1000 : mouseTime.value);
  }
  return formatTime(mouseTime.value);
});
const lineStyleHeight = computed(() => {
  if (props.lineStyle && Object.prototype.hasOwnProperty.call(props.lineStyle, 'height')) {
    return { height: props.lineStyle.height };
  }
  return { height: '6px' };
});
const sliderBarSize = computed(() => {
  const height: number = parseFloat(lineStyleHeight.value.height);
  return height <= 6 ? height * 2 : height * 1.5;
});
const playProgressStyle = computed(() => {
  const checkpointStyle = Object.assign(
    { 'border-color': color.value, background: color.value },
    props.checkpointStyle || {}
  );

  if (checkpointStyle && checkpointStyle.background) {
    return { background: checkpointStyle.background };
  }
  return {};
});
const checkPointStyle = computed(() => {
  let style = '';
  for (let key in props.checkpointStyle) {
    style += `${key}: ${props.checkpointStyle[key]} !important;`;
  }
  return style;
});
const dataDuration = computed(() => {
  if (isDataDuration.value) {
    const data = props.data || [];
    if (data.length < 2) {
      return 0;
    }
    // currentTime 以毫秒推进，dataDuration 保持秒为单位（getPercent/playbackRate 按秒计算）。
    // 统一换算兼容秒级/毫秒级/日期字符串：毫秒差 /1000 还原为秒。
    const start = toMillis(data[0]);
    const end = toMillis(data[data.length - 1]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      return 0;
    }
    return Math.max((end - start) / 1000, 0);
  }
  return 0;
});

// Methods
const bindMouseMove = (eventName, fn, className = uniqueId.value) => {
  const el = document.getElementsByClassName(className)[0];
  if (draggable.value) {
    el.removeEventListener(eventName, fn);
  } else {
    el.addEventListener(eventName, fn);
  }
};

const bindDrag = (className) => {
  interact(`.${className}`).draggable({
    startAxis: 'x',
    lockAxis: 'x',
    enabled: true,
    inertia: true,
    modifiers: [
      interact.modifiers.restrict({
        restriction: 'self'
      })
    ],
    cursorChecker: () => 'pointer',
    listeners: {
      start: () => { draggable.value = true; },
      move: (event) => { if (draggable.value) handleDragMove(event); },
      end: () => { draggable.value = false; }
    }
  });
};

const changePlayState = () => {
  playState.value = !playState.value;
  playState.value ? emitPlaying() : emitPause();
}

const updateDom = () => {
  // if (!$el) return '';
  const progress = getProgress();
  if (!draggable.value) {
    requestNamedAnimationFrame('Slider#update', () => {
      sliderBarWidth.value = (progress * 100).toFixed(2) + '%';
    });
  }
  sliderBarWidth.value = (progress * 100).toFixed(2) + '%';
  return progress;
};

const handleMouseClick = (event, offsetX) => {
  const newTime = getCurrentTime_(event, offsetX);
  setCurrentTime(newTime);
  handleMouseMove(event, offsetX);
  if (playState.value) {
    setTimeout(updateDom, 1000);
  } else {
    updateDom();
  }
};

const handleMouseMove = (event, offsetX) => {
  const newTime = getCurrentTime_(event, offsetX);
  mouseTime.value = newTime;
  mouseLeft.value = event.offsetX || offsetX * getTotalDistance();
};

const handleDragMove = (event) => {
  const totalDistance = getTotalDistance();
  const distance = event.dx / totalDistance + getProgress();
  handleMouseClick(event, distance);
  handleMouseMove(event, distance);
};

const setCurrentTime = (time) => {
  if (typeof time !== 'undefined') {
    if (time < 0) time = 0;
    currentTime.value = isDataDuration.value ? time * 1000 : time;
  }
};

// 与 Vue2/MD 的 defaultPostion 保持一致：按百分比重置初始播放位置。
const applyDefaultPosition = () => {
  const raw = String(props.defaultPostion || '').trim();
  if (!raw.endsWith('%')) {
    return;
  }
  const percent = parseFloat(raw) / 100;
  if (!Number.isFinite(percent)) {
    return;
  }
  const total = isDataDuration.value ? dataDuration.value : (props.duration || 0);
  setCurrentTime(percent * total);
  updateDom();
};

const getTotalDistance = (className = uniqueId.value) => {
  // @ts-ignore
  return document.getElementsByClassName(className)[0].offsetWidth;
};

const getProgress = () => {
  return Number(clamp(getPercent(), 0, 1).toFixed(4));
};

const getPercent = () => {
  if (isDataDuration.value) {
    const currentTimeValue = currentTime.value / 1000;
    return currentTimeValue / dataDuration.value;
  }
  return currentTime.value / props.duration;
};

const getCurrentTime_ = (event, percent) => {
  const distance = event.offsetX;
  const totalDistance = getTotalDistance();
  percent = percent || distance / totalDistance;
  percent = Math.min(1, Math.max(0, percent));
  let newTime = percent * (isDataDuration.value ? dataDuration.value : props.duration);
  return newTime === Infinity ? '' : newTime;
};

const clamp = (number, min, max) => {
  number = Number(number);
  return Math.min(max, Math.max(min, isNaN(number) ? min : number));
};

const enableInterval_ = () => {
  playState.value = true;
  if (updateInterval.value) return;

  updateInterval.value = setInterval(() => {
    currentTime.value += playbackRate.value;

    if (isDataDuration.value) {
      currentTime.value = currentTime.value / 1000 >= dataDuration.value
        ? dataDuration.value * 1000
        : currentTime.value;
    } else {
      currentTime.value = currentTime.value >= props.duration
        ? props.duration
        : currentTime.value;
    }
    updateDom();
  }, UPDATE_REFRESH_INTERVAL.value);
};

const disableInterval_ = () => {
  if (!updateInterval.value) return;
  clearInterval(updateInterval.value);
  updateInterval.value = null;
  playState.value = false;
};

const requestAnimationFrame = (fn: Function) => {
  let id: number;
  const wrappedFn = () => fn();

  id = window.requestAnimationFrame(() => {
    if (rafIds_.value.has(id)) {
      rafIds_.value.delete(id);
    }
    wrappedFn();
  });
  rafIds_.value.add(id);
  return id;
};

const requestNamedAnimationFrame = (name: string, fn: Function) => {
  if (!namedRafs_.value) {
    namedRafs_.value = {};
  }
  const id = requestAnimationFrame(() => {
    fn();
    if (Object.prototype.hasOwnProperty.call(namedRafs_.value, name)) {
      delete namedRafs_.value[name];
    }
  });
  namedRafs_.value[name] = id;
  return name;
};

// 时间点可能来自秒级/毫秒级时间戳，也可能是日期字符串或空值。
// 统一解析：数字按秒/毫秒换算，其余交给 dayjs 解析；失败时回退原始值，
// 避免起始/终点标签显示 Invalid Date。
type TimePoint = number | string | null | undefined;

// 全角标点（：、／、－、空格等）在时序字段里很常见，dayjs 无法解析。
// 统一归一化成半角后再解析，保证 "12-01 17：51：00" 与 "12-01 17:51:00" 等价。
const normalizeTimeText = (value: string) => value
  .replace(/[：]/g, ':')
  .replace(/[／]/g, '/')
  .replace(/[－—–]/g, '-')
  .replace(/[　]/g, ' ');

// 统一把时间点换算成毫秒时间戳：秒级/毫秒级数字，或 dayjs 可解析的日期字符串。
// 播放进度、时间事件与标签共用这一套换算，避免各处重复 parseInt 造成单位不一致。
const toMillis = (value: TimePoint): number => {
  if (value === void 0 || value === null || value === '') {
    return NaN;
  }
  if (typeof value === 'number' || /^-?\d+(\.\d+)?$/.test(String(value))) {
    const numeric = Number(value);
    // 10 位左右是秒级时间戳（需 *1000），13 位左右已是毫秒级。
    return Math.abs(numeric) < 1e11 ? numeric * 1000 : numeric;
  }
  // dayjs 对 "12-01 17:51:00"（无年份）也能稳定解析，归一化全角后直接解析。
  return dayjs(normalizeTimeText(String(value))).valueOf();
};

const toDayjs = (value: TimePoint) => {
  const millis = toMillis(value);
  return Number.isFinite(millis) ? dayjs(millis) : dayjs(NaN);
};

const formatTime = (timestamp: TimePoint) => {
  if (typeof formatter.value === 'function') return formatter.value(timestamp);

  if (!isDataDuration.value) {
    // 时长模式展示相对时间，日期 formatter 不适用；非数字时间点（空值/字符串）按 0 处理。
    return duration2Date(Number(timestamp) || 0);
  }

  const pattern = typeof formatter.value === 'string' && formatter.value
    ? formatter.value
    : 'YYYY-MM-DD HH:mm:ss';
  const date = toDayjs(timestamp);
  // 与 Vue2/MD 一致：解析失败回退原始值，保证标签始终显示可读时间。
  return date.isValid() ? date.format(pattern) : timestamp;
};

const duration2Date = (duration: number) => {
  const $moment = dayjs.duration(duration, 'milliseconds');
  const hours = getZeroPlaceholder($moment.hours());
  const minutes = getZeroPlaceholder($moment.minutes());
  const seconds = getZeroPlaceholder($moment.seconds());
  return [hours, minutes, seconds].join(':');
};

const getZeroPlaceholder = (val: number) => {
  if (val === 0) {
    return '00';
    // @ts-ignore
  } else if (parseInt(val / 10) <= 0) {
    return `0${val}`;
  } else {
    return val;
  }
};

// 圆点滑块靠动态 CSS 定位：.sm-progress-control:before 本身没有 left，
// 需要写入 .<uniqueId>::before { left: X }。document.styleSheets[0] 可能是
// 跨域样式表（insertRule 抛 SecurityError）或空表，导致圆点永远停在起点。
// 用组件专属的 <style> 节点 + textContent 写入，绕开跨域样式表限制。
let sliderStyleEl: HTMLStyleElement | null = null;
const sliderRules = new Map<string, string>();
const modifySliderBarStyle = (style, ruleName = `.${uniqueId.value}::before`) => {
  if (typeof document === 'undefined') {
    return;
  }
  if (!sliderStyleEl || !sliderStyleEl.isConnected) {
    sliderStyleEl = document.createElement('style');
    sliderStyleEl.setAttribute('data-sm-time-slider', uniqueId.value);
    document.head.appendChild(sliderStyleEl);
  }
  sliderRules.set(ruleName, style);
  sliderStyleEl.textContent = Array.from(sliderRules.entries())
    .map(([selector, decl]) => `${selector} { ${decl} }`)
    .join('\n');
};

const emitPlaying = () => {
  emit('playing');
  enableInterval_();
};

const emitPause = () => {
  emit('pause');
  disableInterval_();
};

const emitEnd = () => {
  emit('end');
  disableInterval_();
};

const emitTimePlayerPlay = () => {
  emit('timeplayerplaychanged', playState.value);
  return playState.value;
};

const timePlayerChange = () => {
  // currentTime 是从起点算起的毫秒偏移，加上起点的绝对毫秒时间戳得到当前时刻。
  const startMillis = isDataDuration.value ? toMillis(startValue.value) : 0;
  const currentTimeStamp = currentTime.value + (Number.isFinite(startMillis) ? startMillis : 0);
  if (isDataDuration.value) {
    const lastIndex: number = props.data.findIndex((val, index) => {
      if (index < props.data.length - 1) {
        const timestamp = toMillis(val);
        const nextTimestamp = toMillis(props.data[index + 1]);
        if (timestamp <= currentTimeStamp && nextTimestamp > currentTimeStamp) return true;
      }
      return false;
    });
    const nextIndex = lastIndex === -1 ? -1 : lastIndex + 1 <= props.data.length ? lastIndex + 1 : lastIndex;
    return { currentTimeStamp, lastIndex, nextIndex };
  } else {
    return { currentDuration: currentTimeStamp };
  }
};

let componentMounted = false;
let initialTimeChangeEmitted = false;

const hasInitialTimeData = () => !isDataDuration.value || props.data.length > 0;

const emitInitialTimeChange = () => {
  if (initialTimeChangeEmitted || !hasInitialTimeData()) return;
  initialTimeChangeEmitted = true;
  emit('timeplayerchanged', timePlayerChange());
};

const init = () => {
  props.autoPlay ? emitPlaying() : emitPause();
};

// Watchers
watch(() => draggable.value, () => {
  bindMouseMove('mousemove', handleMouseMove);
  bindMouseMove('click', handleMouseClick);
});

watch(() => sliderBarWidth.value, () => {
  const left = sliderBarWidth.value === '100.00%' ? `calc(100% - ${sliderBarSize.value}px)` : sliderBarWidth.value;
  modifySliderBarStyle(`left:${left} !important`);
});

watch(() => lineStyleHeight.value, () => {
  modifySliderBarStyle(`width:${sliderBarSize.value}px !important;height:${sliderBarSize.value}px !important`);
});

watch(() => props.checkpointStyle, () => {
  modifySliderBarStyle(checkPointStyle.value);
}, { immediate: true });

watch(() => currentTime.value, () => {
  if (
    (isDataDuration.value && currentTime.value >= dataDuration.value * 1000) ||
    (!isDataDuration.value && currentTime.value >= props.duration)
  ) {
    if (!props.loop) {
      updateDom();
      emitEnd();
    } else if (props.loop && playState.value) {
      currentTime.value = 0;
    }
  }
  if (componentMounted && hasInitialTimeData()) {
    initialTimeChangeEmitted = true;
    emit('timeplayerchanged', timePlayerChange());
  }
}, { immediate: true });

watch(() => props.data?.length ?? 0, async (length, previousLength) => {
  if (previousLength === 0 && length > 0) {
    await nextTick();
    emitInitialTimeChange();
  }
}, { flush: 'post' });

watch(() => props.defaultPostion, () => {
  applyDefaultPosition();
}, { immediate: true });

watch(() => props.autoPlay, () => {
  props.autoPlay ? emitPlaying() : emitPause();
}, { immediate: true });

watch(() => playState.value, () => {
  emitTimePlayerPlay();
}, { immediate: true });

onMounted(async () => {
  await nextTick();
  componentMounted = true;
  emitInitialTimeChange();
  bindDrag(uniqueId.value);
  bindMouseMove('mousemove', handleMouseMove);
  bindMouseMove('click', handleMouseClick);
  init();
});

onBeforeUnmount(() => {
  if (updateInterval.value) {
    clearInterval(updateInterval.value);
    updateInterval.value = null;
  }
  for (const id of rafIds_.value) {
    cancelAnimationFrame(id);
  }
  rafIds_.value.clear();
  if (sliderStyleEl && sliderStyleEl.parentNode) {
    sliderStyleEl.parentNode.removeChild(sliderStyleEl);
    sliderStyleEl = null;
  }
  interact(`.${uniqueId.value}`).unset();
});

</script>