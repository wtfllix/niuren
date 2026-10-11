<script>
import MapCanvas from "@/components/MapCanvas.vue";

export default {
  components: {
    MapCanvas
  },
  props: {
    mapName: {
      type: String,
      required: true,
    }
  },
  mounted() {
    this.$store.commit('changeCurrentMap', this.mapName);
  }
}
</script>

<template>
  <div class="page__wrapper">
    <map-canvas
      :mapName="mapName"
    />
  </div>
</template>

<style scoped>
.page__wrapper {
  height: calc(100vh - 50px);
  height: calc(100dvh - 50px);
  min-height: 0;
  display: flex;
  flex-direction: column;
}
</style>
