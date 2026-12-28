import { blankPaper, uid } from '../../model'
import { addThread, anchorAt, saveVersion } from './notes'

/** A self-contained exercise with synthetic classroom observations and a real, actionable comment. */
export function reviewExample() {
  const first = '四次记录的用时不同。'
  const text = String.raw`# 课堂任务完成时长的描述统计

## 1 观察材料

本例使用四条模拟记录演示计算过程与论文审阅，单位为分钟。[^demo]

| 任务记录 | 甲 | 乙 | 丙 | 丁 |
| --- | --- | --- | --- | --- |
| 完成时长 | 18 | 22 | 24 | 32 |

将四条记录写为列向量。

$$
X=\begin{pmatrix}18\\22\\24\\32\end{pmatrix}
$$

## 2 计算方法

设第 $i$ 条记录的时长为 $x_i$，样本量为 $n=4$。样本均值为

$$
\bar{x}=\frac{1}{n}\sum_{i=1}^{n} x_i=24
$$

以样本标准差描述记录的离散程度。

$$
s=\sqrt{\frac{\sum_{i=1}^{n}(x_i-\bar{x})^2}{n-1}}=\sqrt{\frac{104}{3}}\approx 5.89
$$

## 3 结果与局限

四次记录的用时不同。平均完成时长为 24 分钟，样本标准差约为 5.89 分钟。

以上数据仅描述本组记录，不能用来判断某种教学方式是否有效。

[^demo]: 模拟记录仅供练习，请在正式提交前替换。统计量以未舍入值计算，展示时保留两位小数。`
  const initial = blankPaper(
    text.replace('平均完成时长为 24 分钟，样本标准差约为 5.89 分钟。', '平均用时为 24 分钟。'),
    'paper',
  )
  const version = saveVersion(initial, '统计描述初稿（演示）')
  return addThread(
    { ...version, text },
    {
      id: uid(),
      author: '导师（演示）',
      created: Date.now(),
      origin: 'manual',
      status: 'open',
      original: first,
      anchor: anchorAt(text, text.indexOf(first), first.length),
      message: '可否直接写出最短、最长时间和极差？这样读者不必回到表格中计算。',
      suggestion: '完成时长从 18 分钟到 32 分钟，极差为 14 分钟。',
      replies: [],
    },
  )
}
