<script setup lang="ts">
import TimeLine from '../time-line.vue'
import '../style'

const data = [1599810915, 1599810920, 1599810925, 1599810930]
const labelStyle = {
  fontSize: 12,
  fontFamily: '微软雅黑',
  fontWeight: 'normal'
}
</script>
<template>
  <div>
    <TimeLine :data="data" formatter="MM-DD HH:mm:ss" :label="labelStyle" />
  </div>
</template>
