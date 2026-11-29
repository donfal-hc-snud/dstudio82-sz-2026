# RhythmicVisual v12-lite — Web (1.0.0)

[`../v12/`](../v12/) 웹 1.3.0에서 포크한 가벼운 전시용 버전입니다. 배포: **rhythm-visualiser-lite.vercel.app** (Vercel 프로젝트 `rhythm-visualiser-lite`, Root Directory `v12-lite`).

공유 기록은 v12와 **별도의 Blob 저장소**를 씁니다. lite는 갤러리 인덱스를 5 × 5로 잘라 저장하므로, 같은 저장소를 쓰면 v12의 8 × 8 화면도 줄어들고 lite의 All clear가 v12 화면까지 비우게 되기 때문입니다.

## 실행

```sh
npm run dev      # http://127.0.0.1:5173 (메모리 공유 갤러리 포함)
npm test
npm run build    # dist/
```

## v12와 다른 점

| 항목 | v12-lite |
|---|---|
| white brightness | 기본 0.3 (조절 가능) |
| spectrum opacity | 기본 0.05 (조절 가능) |
| spectrum spread / softness / resolution | 280 / 1 / 0.1 고정, 슬라이더 없음 |
| P.x | 조절 가능 (기본 3) |
| P.y | 슬라이더 없음 (내부값 −5) |
| P.z | 0.8 고정, 슬라이더 없음 |
| 내보내기 | 모두 제거 (SVG, GLB) |
| 히스토리 | **Hide depth history** 버튼 하나로 숨기기/보이기 전환 (History 토글 삭제) |
| 카메라 | Perspective 전용 (Camera 모드 버튼 삭제, Default view(R)는 유지) |
| 도움말 | "Dial turn: meter" 삭제 |
| 히스토리 개수 | X 방향 박자 묶음 5개 × Z 방향 깊이 5개 (최대 25세트) |
| 렌더 해상도 | 최대 960 × 540, 창 크기에 맞게 확대 표시 |

렌더 해상도: 웹 페이지는 브라우저 창 크기를 직접 바꿀 수 없어(보안 정책), 내부 렌더 해상도를 960 × 540으로 정하고 창에 맞춰 늘려 보여줍니다. 16:9가 아닌 창에서는 비율에 맞춰 그 안에서 정해집니다(예: 1440 × 900 창 → 864 × 540).

그 밖의 동작(첫 화면 공유 히스토리, 마지막 박자 시작, 박자 순서, All clear, RANDOM 색, 징 소리 등)은 v12와 같습니다.

## 검증

`npm test`(단위 19개), `tests/browser.mjs`, `tests/stress-browser.mjs`(5 × 5). 브라우저 테스트는 lite 기본값·고정 파라미터, 삭제된 메뉴와 내보내기, 단일 히스토리 버튼, perspective 전용, 960 × 540 상한을 검사합니다.
