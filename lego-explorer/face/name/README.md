# "두기야" 알아듣기
- `mel.onnx`, `emb.onnx`: [openWakeWord](https://github.com/dscripka/openWakeWord) v0.5.1 이 공개한 `melspectrogram.onnx`, `embedding_model.onnx`. 코드와 함께 Apache License 2.0 (구글 speech embedding 모델에서 옴).
- `name.json`: "두기야"인지 점수를 내는 작은 부분. 컴퓨터가 만든 목소리와 공개 한국어 말소리(FLEURS, CC BY 4.0)로 직접 가르쳤다. 마스터 휴님의 녹음도 함께 썼고, 녹음은 올리지 않았다.
- `level`보다 높은 점수가 `times`번 이어지면 부른 것으로 본다.
- `roll.json`: 바퀴가 도는 동안 쓰는 부분. "두기야" 점수와 사람 말소리 점수를 낸다. 위의 소리에 컴퓨터로 만든 바퀴 소리와 기계 소리([ESC-50](https://github.com/karolpiczak/ESC-50), CC BY-NC 3.0, K. J. Piczak)를 섞어 가르쳤다. 비영리로만 쓴다.
