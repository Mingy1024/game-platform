<!-- 遊戲畫面還沒準備好（下載中、下載失敗）時蓋住整個畫面 -->
<template>
  <div
    data-game-stage
    class="on-dark fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-stage p-6 text-center text-stage-text"
  >
    <slot>
      <span class="ps-spinner size-10 rounded-full border-4 border-stage-text/20 border-t-accent" role="status" />
    </slot>
  </div>
</template>
