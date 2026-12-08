# 계속 학습

오이는 세 단계로 배워요. 앞의 두 단계는 켜 두기만 하면 저절로 되고, 마지막 단계는 원할 때 PC에서 해요.

## 1. 대화할 때마다 배우기 (바로 효과)

대화 한 차례가 끝나면, 서버가 뒤에서 같은 로컬 모델에게 방금 대화를 보여 주고 두 가지를 뽑아요.

- **나에 대한 것**: 이름, 가족, 하는 일, 사는 곳, 좋아하는 것, 자주 하는 일 같은 오래 가는 사실
- **바라는 점**: "답을 더 짧게", "금액은 만 원 단위로"처럼 말투나 일 처리 방식에 대한 바람

뽑은 것은 기억에 더해지고(출처: "대화에서 배움"), 다음 대화부터 지시문에 들어가요.
나에 대한 것은 참고 데이터로, 바라는 점은 따라야 할 선호로 들어가요. 안전 규칙보다 앞서지는 않아요.

- 사용자가 직접 말한 것만 뽑아요. 비서가 한 말, 추측, 한 번만 필요한 부탁, 비밀번호·카드번호 같은 값은 빼요.
- 띄어쓰기나 문장부호만 다른 같은 기억은 한 번만 저장해요.
- 대화 응답을 기다리게 하지 않아요. 한 사람의 학습은 한 번에 하나씩 뒤에서 돌고, 2분이 넘으면 그만둬요.
- 끄려면 **앱 탭 > 비서·학습·Claude 설정 > 학습 > 대화하면서 배우기**를 꺼요. 꺼도 대화 기록(학습 데이터)은 쌓여요.
- 배운 것은 같은 화면의 **기억**에서 고치거나 지울 수 있어요.

## 2. 👍·👎로 가르치기

비서의 마지막 답 아래에 작은 👍·👎가 있어요.

- 👍: 좋은 답으로 표시해요. 미세조정 데이터에서 좋은 예시가 돼요.
- 👎: "어떻게 답하면 좋을까요?" 창이 떠요. 고칠 점을 적으면 모델이 다음부터 지킬 규칙 한 문장으로 바꿔
  "피드백에서 배움" 기억으로 남기고, 화면에 "배운 점: …"으로 보여 줘요. 모델이 없으면 적은 말을 그대로 남겨요.

## 3. 모델 자체를 학습시키기 (선택, PC에서)

1·2단계는 모델 가중치를 바꾸지 않아요. 지시문에 기억을 넣는 방식이라 바로 효과가 나지만, 기억이 아주 많아지면
지시문이 길어져요. 말투와 일 처리 방식을 모델에 아예 새기고 싶으면 쌓인 데이터로 LoRA 미세조정을 해요.

### 데이터

대화 한 차례마다, 그리고 Claude에게 물은 답마다 한 줄씩 쌓여요.

```json
{"messages":[{"role":"user","content":"이번 달 카드값 얼마야?"},{"role":"assistant","content":"123만 원이에요."}],"source":"chat","rating":"good","createdAt":"2026-12-08T03:00:00.000Z"}
```

- `source`: `chat`(대화) 또는 `claude`(Claude가 답한 것. 로컬 모델이 따라 배우기 좋은 예시)
- `rating`: `good`(👍) / `bad`(👎) / 없음(평가 안 함)
- `correction`: 👎 때 적은 고칠 점

**앱 탭 > 비서·학습·Claude 설정 > 학습 > 학습 데이터 내려받기**를 누르면 `oi-learning.jsonl`을 받아요.
기본 파일에는 👎 답이 빠져 있어서 바로 학습에 넣어도 돼요. **아쉬운 답까지 전부**는 👎와 고칠 점까지 모두 담아요
(선호 학습이나 직접 고쳐 쓰기용).

### 학습 예시 (Hugging Face TRL + LoRA)

아래는 흔히 쓰는 방법의 예시예요. 이 저장소의 테스트는 내보내기 형식까지만 확인했고, 학습 자체는 여기서 돌려 보지 않았어요.
GPU 메모리가 적으면 작은 모델로 먼저 해 보세요.

```bash
pip install -U transformers trl peft datasets accelerate
```

```python
from datasets import load_dataset
from peft import LoraConfig
from trl import SFTConfig, SFTTrainer

data = load_dataset("json", data_files="oi-learning.jsonl", split="train").select_columns(["messages"])
trainer = SFTTrainer(
    model="여기에-쓰는-모델의-Hugging-Face-원본-ID",  # GGUF가 아니라 원본 가중치
    train_dataset=data,
    args=SFTConfig(
        output_dir="oi-lora",
        num_train_epochs=2,
        per_device_train_batch_size=1,
        gradient_accumulation_steps=8,
        learning_rate=1e-4,
        bf16=True,  # GTX 10 시리즈처럼 bf16을 못 쓰는 그래픽카드는 bf16=False, fp16=True
    ),
    peft_config=LoraConfig(r=16, lora_alpha=32, target_modules="all-linear", task_type="CAUSAL_LM"),
)
trainer.train()
trainer.save_model("oi-lora")
```

### llama.cpp에 붙이기

llama.cpp 저장소의 변환 스크립트로 LoRA를 GGUF로 바꾼 뒤, 모델을 띄울 때 함께 불러요.

```bash
python convert_lora_to_gguf.py --base 원본-모델-폴더 --outfile oi-lora.gguf oi-lora
llama-server -m 지금-쓰는-모델.gguf --lora oi-lora.gguf ...(기존 옵션 그대로)
```

오이 서버 설정은 바꿀 필요가 없어요. 결과가 마음에 안 들면 `--lora`만 빼고 다시 띄우면 돼요.

## 서버 API

| 경로 | 설명 |
| --- | --- |
| `GET /api/agent/learning` | 기억·바라는 점·학습 데이터 수 |
| `POST /api/agent/learning/settings` | `{ "auto": true \| false }` |
| `POST /api/agent/learning/feedback` | `{ user, assistant, rating: "good" \| "bad", correction?, threadId?, messageId? }` |
| `GET /api/agent/learning/export` | JSONL. `?all=1`이면 👎까지 |
