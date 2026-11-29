# RhythmicVisual v12-litelite

`data/curves2.abc`(Houdini, 커브 7개 × 154점)의 일곱 리듬 커브를 v12-lite의 드로잉 방식으로
**동시에, 위에서 아래로** 화면 한가운데에 그립니다. 인터페이스는 없습니다. 배포: rhythm-visualiser-litelite.vercel.app

- 커브: abc의 점을 RhythmicVisual 생성기로 역산한 12/3 리듬 7개
  (`5 6 1` · `4 5 3` · `5 1 5 1` · `3 4 5` · `2 3 2 4 1` · `3 4 3 2` · `4 2 4 2`).
  생성기가 abc의 모든 점을 오차 0.0007 단위 이하로 재현하며, 각 커브의 시작점과 Z 간격(0.1)은 abc 그대로입니다.
- 파라미터: v12-lite 기본값으로 고정 — white brightness 0.3, spectrum opacity 0.05, spread 280,
  softness 1, resolution 0.1, Invert ON(#F4F4F4), 흰 커브, 레인보우 빛, Area: Alternating, 원근 카메라 정면.
- 시간: 일곱 커브가 하나의 시계(12/3 = 4초)를 공유합니다. 한 번 그려진 뒤 v12-lite처럼 틈(gap)이 흐르며
  반복되고, 맨 앞 커브의 큰 원(리플)이 생길 때마다, 즉 드로잉이 시작될 때마다 징이 울립니다.
- 소리: 브라우저가 자동 재생을 막으면 화면을 처음 클릭·터치하거나 키를 누를 때 소리가 켜지고,
  드로잉이 처음부터 징과 함께 다시 시작합니다. 전시 PC에서는 Chrome을
  `--autoplay-policy=no-user-gesture-required`(키오스크라면 `--kiosk`와 함께)로 실행하면 바로 징과 함께 시작합니다.
- 해상도: 창 크기를 따라 렌더 해상도가 바뀝니다(최대 1920 × 1080).

## 실행과 검증

```bash
npm run dev            # http://127.0.0.1:5174
npm test               # abc → 리듬 역산이 모든 점을 재현하는지
npm run test:browser   # UI 없음, 중앙 정렬, 첫 징 = 드로잉 시작, 클릭 시 재시작, 창 크기 추종
npm run figure         # data/curves2-points.json → src/figure.js 재생성
```

다른 abc를 쓰려면 같은 형식(`{counts, points}`)의 점 JSON을 만들어 `node scripts/abc-figure.mjs <points.json>`을 실행합니다.
