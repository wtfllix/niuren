<script>
import MapCard from "@/components/MapCard.vue";
import { getThumbnails } from '@/libs/mapsParams';
import bgImg from '@/assets/img/pubg-bg.webp';

export default {
  data() {
    return {
      bgimg: `url(${bgImg})`,
      maps: getThumbnails(),
    };
  },
  components: {
    MapCard
  },
  mounted() {
    this.$store.commit('changeCurrentMap', '');
  }
}
</script>

<template>

<div class="main">
  <div class="main_cards">
    <map-card
      v-for="map in maps" :key="map.key"
        :map-img="map.thumb"
        :map-name="map.name"
        :map-sub="map.englishName"
      @click="$router.push(`/${map.key}`)"
    />
  </div>
</div>

</template>

<style scoped>
/* Viewport-based, bottom-aligned: the PUBG background keeps the full first screen
   and the seven map entries sit in one row above the fold. */
.main{
  height: calc(100vh - 50px);
  height: calc(100dvh - 50px);
  min-height: 0;
  overflow-y: auto;
  padding-top: 24px;
  background-color: black;
  background-image: v-bind(bgimg);
  background-size: cover;
  background-position: center top;
  filter: brightness(0.9);
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  align-items: center;
}
.main_cards{
  width: min(calc(100% - 48px), 1600px);
  margin: auto auto 24px;
  flex-shrink: 0;
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 14px;
}

@media (max-width: 1200px) {
  .main_cards{
    width: min(calc(100% - 36px), 960px);
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }
}

@media (max-width: 900px) {
  /* Phones scroll normally instead of squeezing seven cards into one screen. */
  .main{
    height: auto;
    min-height: calc(100vh - 50px);
    min-height: calc(100dvh - 50px);
    overflow: visible;
    padding-top: 0;
    justify-content: flex-start;
  }
  .main_cards{
    width: min(calc(100% - 28px), 560px);
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    margin: 16px auto 20px;
  }
}
</style>
