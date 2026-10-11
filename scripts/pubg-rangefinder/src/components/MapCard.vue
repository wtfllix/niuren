<script>
export default {
  props: {
    mapName: {
      type: String,
      required: true,
    },
    mapSub: {
      type: String,
      default: '',
    },
    mapImg: {
      type: String,
      required: true,
    }
  },
  data() {
    return {
      thumb: this.mapImg,
      name: this.mapName,
      sub: this.mapSub,
    }
  }
}
</script>

<template>
<!-- Real button: click, Enter and Space all work, and the parent @click falls through. -->
<button type="button" class="card" :aria-label="sub ? `${name} ${sub}` : name">
  <span class="img__wrapper">
    <img :src="thumb" :alt="name" class="card__img">
  </span>
  <span class="text_wrapper">
    <span class="card__name">{{ name }}</span>
    <span v-if="sub" class="card__sub">{{ sub }}</span>
  </span>
</button>
</template>

<style scoped>
.card{
  width: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
  border: 1px solid #ffffff3d;
  border-radius: 8px;
  background-color: rgb(245 245 245 / 96%);
  font: inherit;
  text-align: center;
  cursor: pointer;
  transition:
    transform 180ms ease,
    box-shadow 180ms ease,
    border-color 180ms ease;
}
.card:hover,
.card:focus-visible{
  border-color: #71bf1a;
  box-shadow: 0 12px 28px rgb(0 0 0 / 28%);
  transform: translateY(-6px);
}
.card:focus-visible{
  outline: 2px solid #71bf1a;
  outline-offset: 2px;
}
.img__wrapper{
  display: block;
  width: 100%;
  aspect-ratio: 1 / 1;
  overflow: hidden;
  background-color: #1b2b31;
}
.card__img{
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.text_wrapper{
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 42px;
  padding: 4px 6px 6px;
  line-height: 1.25;
}
.card__name{
  color: #1b2b31;
  font-size: clamp(14px, 1.15vw, 20px);
  font-weight: 600;
}
.card__sub{
  color: #5c6f74;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: .08em;
}
</style>
