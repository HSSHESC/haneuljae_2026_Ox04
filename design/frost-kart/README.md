# frost-kart — 카트 Frost.glb 원본

게임이 쓰는 `game/assets/karts/Frost.glb`를 만든 원본이다. 게임 실행에는 쓰이지 않는다.

| 파일 | 내용 |
|---|---|
| `build.py` | 외부 에셋 없이 카트 메시와 빨강·파랑 도색 아틀라스(`paint.png`)를 만들어 `Frost.glb`로 쓴다. 이 폴더에서 `python build.py` (Pillow, NumPy 필요) |
| `Frost.blend` | Blender 파일 |
| `make_scene.py` | Blender에서 `Frost.glb`를 불러와 미리보기 장면을 만드는 스크립트 |
| `viewer.template.html` | 미리보기 뷰어 틀 |

새로 만든 `Frost.glb`는 `game/assets/karts/`에 복사한다.
