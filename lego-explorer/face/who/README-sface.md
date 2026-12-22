# ptmaker-face-sface

静态资源包，供 ptmaker 网页与小程序经 jsdmirror / jsDelivr 取；不含可执行入口。

模型出自 opencv_zoo 的 face_recognition_sface_2021dec.onnx（Apache-2.0，https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface）。做过的改动（tools/scripts/face-probe/export.py）：输入改成摆正好的 112×112 RGBA 像素字节，转小数、去透明度、通道顺序、换成通道在前、原模型的「减 127.5 乘 1/128」都在模型里做；BatchNormalization 并进卷积与全连接、PRelu 改写成 Clip 组合、去掉 Dropout（权重不变）；输出 feature（128 维特征，已经归一成长度 1）；权重存成半精度、模型里用 Cast 换回 float32 算。
