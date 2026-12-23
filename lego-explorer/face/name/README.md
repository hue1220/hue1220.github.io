# "두기야" 알아듣기
- `mel.onnx`, `emb.onnx`: [openWakeWord](https://github.com/dscripka/openWakeWord) v0.5.1 이 공개한 `melspectrogram.onnx`, `embedding_model.onnx`. 코드와 함께 Apache License 2.0 (구글 speech embedding 모델에서 옴).
- `name.json`: "두기야"인지 점수를 내는 작은 부분. 컴퓨터가 만든 목소리와 공개 한국어 말소리(FLEURS, CC BY 4.0)로 직접 가르쳤다. 식구 목소리는 쓰지 않았다.
- `level`보다 높은 점수가 `times`번 이어지면 부른 것으로 본다.
