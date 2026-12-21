# TÀI LIỆU ÔN TẬP VẤN ĐÁP: THUẬT TOÁN A2C (ADVANTAGE ACTOR–CRITIC)

* **Môn học:** Học Tăng Cường (Reinforcement Learning - HK7)
* **Mục đích:** Tài liệu hệ thống hóa lý thuyết và mã giả gốc phục vụ in ấn, ôn tập và trả lời vấn đáp theo thang tiêu chí 4 phần (8 điểm).
* **Nguồn học thuật gốc:**
  1. Volodymyr Mnih et al. (2016) — *Asynchronous Methods for Deep Reinforcement Learning* (`arXiv:1602.01783`, ICML 2016), **Algorithm S3** (phần Supplementary Material).
  2. OpenAI (2017) — *OpenAI Baselines: ACKTR & A2C* (biến thể đồng bộ của Algorithm S3).
  3. Richard S. Sutton & Andrew G. Barto (2018) — *Reinforcement Learning: An Introduction* (2nd Ed.), Chương 13, Mục 13.5 (*Actor–Critic Methods*, trang 332).

---

## PHỤ LỤC ĐẦU TRANG: MÃ GIẢ GỐC ĐỂ ĐỐI CHIẾU KHI VẤN ĐÁP

> **Lưu ý học thuật:** Thuật toán **A2C** do OpenAI giới thiệu năm 2017 dưới dạng biến thể **đồng bộ (Synchronous)** của **Algorithm S3** trong bài báo gốc Mnih et al. (2016), vì vậy không có một bài báo PDF riêng biệt mang tên A2C. Khi vấn đáp, đối chiếu trực tiếp từng dòng từ khung **Algorithm S3** gốc dưới đây và chỉ rõ điểm đồng bộ hóa sang A2C.

### A. Mã giả gốc Algorithm S3 (Mnih et al., 2016)

```text
Algorithm S3: Asynchronous advantage actor-critic - pseudocode for each actor-learner thread.
------------------------------------------------------------------------------------------------
// Assume global shared parameter vectors θ and θ_v and global shared counter T = 0
// Assume thread-specific parameter vectors θ' and θ'_v
Initialize thread step counter t ← 1
repeat
    Reset gradients: dθ ← 0 and dθ_v ← 0.
    Synchronize thread-specific parameters θ' = θ and θ'_v = θ_v
    t_start = t
    Get state s_t
    repeat
        Perform a_t according to policy π(a_t | s_t; θ')
        Receive reward r_t and new state s_{t+1}
        t ← t + 1
        T ← T + 1
    until terminal s_t or t - t_start == t_max

    R = { 0              for terminal s_t
        { V(s_t, θ'_v)   for non-terminal s_t  // Bootstrap from last state

    for i ∈ {t - 1, ..., t_start} do
        R ← r_i + γ R
        Accumulate gradients wrt θ':   dθ   ← dθ   + ∇_{θ'} log π(a_i | s_i; θ')(R - V(s_i; θ'_v))
        Accumulate gradients wrt θ'_v: dθ_v ← dθ_v + ∂(R - V(s_i; θ'_v))^2 / ∂θ'_v
    end for
    Perform asynchronous update of θ using dθ and of θ_v using dθ_v.
until T > T_max
------------------------------------------------------------------------------------------------
```

### B. Bản chuyển thể đồng bộ cho A2C (Synchronous Advantage Actor–Critic)

```text
Algorithm: Synchronous Advantage Actor-Critic (A2C) -- adapted from Mnih et al. (2016)
------------------------------------------------------------------------------------------------
// Assume shared parameter vectors θ and θ_v, global counter T = 0, and N parallel workers
Initialize step counter t ← 1
repeat
    Reset gradients: dθ ← 0 and dθ_v ← 0.
    t_start = t
    for each worker k ∈ {1, ..., N} in parallel do
        Get state s_t^(k)
        repeat
            Perform a_t^(k) according to policy π(a_t^(k) | s_t^(k); θ)
            Receive reward r_t^(k) and new state s_{t+1}^(k)
            t ← t + 1
            T ← T + 1
        until terminal s_t^(k) or t - t_start == t_max

        R^(k) = { 0               for terminal s_t^(k)
                { V(s_t^(k); θ_v) for non-terminal s_t^(k)  // Bootstrap from last state

        for i ∈ {t - 1, ..., t_start} do
            R^(k) ← r_i^(k) + γ R^(k)
            Accumulate gradients wrt θ:   dθ   ← dθ   + ∇_θ log π(a_i^(k) | s_i^(k); θ)(R^(k) - V(s_i^(k); θ_v))
            Accumulate gradients wrt θ_v: dθ_v ← dθ_v + ∂(R^(k) - V(s_i^(k); θ_v))^2 / ∂θ_v
        end for
    end for
    Perform synchronous update of θ using dθ / N and of θ_v using dθ_v / N.
until T > T_max
------------------------------------------------------------------------------------------------
```

---

## PHẦN 1: HIỂU KHÁI QUÁT (2 điểm)

### 1. Mục đích và ý nghĩa khái quát của thuật toán
* **Bản chất:** **A2C (Advantage Actor–Critic)** là thuật toán Học tăng cường không mô hình (**Model-free**), học theo chính sách hiện hành (**On-policy**), kết hợp đồng thời hai trường phái **Policy-based (Actor)** và **Value-based (Critic)** theo cơ chế cập nhật **đồng bộ (Synchronous)**.
* **Mục đích ra đời:**
  1. **Giảm phương sai so với Policy Gradient thuần túy (REINFORCE):** REINFORCE dùng tổng phần thưởng thực tế cả episode $G_t$ nên phương sai rất cao và chỉ học được khi episode kết thúc. A2C dùng hàm giá trị trạng thái $V(s)$ làm đường cơ sở (baseline) để tính **Lợi thế (Advantage)** và dùng **Bootstrapping** sau mỗi $t_{\max}$ bước.
  2. **Khắc phục hạn chế của Value-based (DQN):** DQN không học trực tiếp chính sách ngẫu nhiên và khó áp dụng cho không gian hành động lớn hoặc liên tục. Actor của A2C xuất trực tiếp phân phối xác suất hành động $\pi_\theta(a \mid s)$.
  3. **Đơn giản hóa và ổn định hóa A3C:** A3C cập nhật bất đồng bộ đa luồng dễ gây lệch đạo hàm (*stale gradients*) và tận dụng GPU kém. A2C đồng bộ các worker theo batch để vừa phá vỡ tương quan dữ liệu, vừa ổn định hội tụ.
* **Ý nghĩa trực giác của 2 thành phần:**
  * **Actor ($\pi_\theta(a \mid s)$):** "Người thực hiện" — quyết định xác suất chọn hành động $a$ tại trạng thái $s$.
  * **Critic ($V_{\theta_v}(s)$):** "Người chấm điểm" — ước lượng giá trị kỳ vọng của trạng thái $s$, cho Actor biết hành động vừa thực hiện **tốt hơn hay tệ hơn mức trung bình kỳ vọng**.

### 2. Các bước chính của thuật toán A2C
1. **Khởi tạo:** Khởi tạo tham số mạng Actor $\theta$, Critic $\theta_v$, biến đếm bước toàn cục $T = 0$ và $N$ môi trường chạy song song (workers).
2. **Thu thập trải nghiệm đồng bộ (Synchronous Rollout):** Cho cả $N$ worker cùng tương tác với môi trường theo chính sách $\pi_\theta$ trong tối đa $t_{\max}$ bước (hoặc đến trạng thái kết thúc).
3. **Ước lượng mục tiêu & Advantage:** Tại trạng thái cuối đoạn rollout, dùng Critic để bootstrap giá trị còn lại ($0$ nếu terminal, $V(s_t; \theta_v)$ nếu chưa terminal); duyệt ngược tính lợi nhuận $n$-step $R$ và Advantage $A = R - V(s; \theta_v)$.
4. **Cập nhật đồng bộ (Synchronous Update):** Tích lũy và lấy trung bình gradient từ cả $N$ worker để cập nhật $\theta$ (tối đa hóa phần thưởng kỳ vọng + entropy) và $\theta_v$ (tối thiểu hóa sai số dự đoán giá trị), sau đó hủy dữ liệu cũ và lặp lại cho đến khi $T > T_{\max}$.

### 3. Các công thức chính của thuật toán
* **Lợi nhuận mục tiêu $n$-step (n-step Return):**
  $$R_t = \sum_{j=0}^{n-1} \gamma^j r_{t+j} + \gamma^n V(s_{t+n}; \theta_v) \quad (\text{với } V(s_{\text{terminal}}; \theta_v) = 0)$$
* **Hàm lợi thế ước lượng (Advantage Function):**
  $$\hat{A}_t = R_t - V(s_t; \theta_v)$$
* **Gradient cập nhật Actor (có Entropy regularization tùy chọn):**
  $$d\theta \leftarrow d\theta + \nabla_\theta \log \pi(a_t \mid s_t; \theta)\big(R_t - V(s_t; \theta_v)\big) + \beta \nabla_\theta H(\pi(\cdot \mid s_t; \theta))$$
* **Hàm mất mát & Gradient cập nhật Critic:**
  $$L_{\text{Critic}}(\theta_v) = \big(R_t - V(s_t; \theta_v)\big)^2, \qquad d\theta_v \leftarrow d\theta_v + \frac{\partial \big(R_t - V(s_t; \theta_v)\big)^2}{\partial \theta_v}$$

---

## PHẦN 2: HIỂU CHI TIẾT — TRÌNH BÀY TỪNG DÒNG TRONG MÃ GIẢ GỐC (2 điểm)

Dưới đây là giải thích chi tiết từng dòng theo **Algorithm S3 gốc (Mnih et al., 2016)** kèm phần chỉ rõ điểm đồng bộ sang **A2C**:

1. **`// Assume global shared parameter vectors θ and θ_v and global shared counter T = 0`**
   * Định nghĩa hai bộ trọng số toàn cục dùng chung: $\theta$ (mạng Actor $\pi$) và $\theta_v$ (mạng Critic $V$), cùng biến đếm $T$ theo dõi tổng số bước đã huấn luyện trên toàn hệ thống.
2. **`// Assume thread-specific parameter vectors θ' and θ'_v`**
   * *(Trong A3C gốc)* Mỗi luồng giữ một bản sao trọng số cục bộ $(\theta', \theta'_v)$ để tự chạy độc lập mà không bị khóa (lock) khi luồng khác cập nhật.
   * *(Chuyển sang A2C)* Không cần bản sao $(\theta', \theta'_v)$ riêng; cả $N$ worker dùng trực tiếp chung $(\theta, \theta_v)$ vì mọi cập nhật đều đồng bộ.
3. **`Initialize thread step counter t ← 1`**
   * Khởi tạo bộ đếm bước cục bộ $t = 1$ cho đợt rollout.
4. **`repeat`**
   * Bắt đầu vòng lặp huấn luyện chính (mỗi vòng tương ứng 1 chu kỳ thu thập tối đa $t_{\max}$ bước và 1 lần cập nhật trọng số).
5. **`Reset gradients: dθ ← 0 and dθ_v ← 0.`**
   * Đưa hai biến tích lũy đạo hàm $d\theta$ (Actor) và $d\theta_v$ (Critic) về 0 trước khi tính cho đoạn rollout mới, tránh cộng dồn nhầm gradient từ chu kỳ trước.
6. **`Synchronize thread-specific parameters θ' = θ and θ'_v = θ_v`**
   * *(Trong A3C gốc)* Đồng bộ trọng số mới nhất từ mạng toàn cục về luồng trước khi thu thập mẫu (đảm bảo dữ liệu sinh ra thuộc chính sách hiện hành — tính **On-policy**). *(Trong A2C không cần chép riêng vì dùng trực tiếp $\theta, \theta_v$).*
7. **`t_start = t`**
   * Đánh dấu mốc thời gian bắt đầu của đoạn rollout hiện tại để tính giới hạn độ dài ($t - t_{\text{start}} == t_{\max}$) và làm điểm dừng cho vòng lặp duyệt ngược.
8. **`Get state s_t`**
   * Đọc trạng thái hiện tại $s_t$ từ môi trường.
9. **`repeat` ... `until terminal s_t or t - t_start == t_max`** *(Pha thu thập dữ liệu — Rollout)*
   * **`Perform a_t according to policy π(a_t | s_t; θ')`:** Lấy mẫu ngẫu nhiên hành động $a_t$ từ phân phối xác suất của Actor hiện tại (giúp Agent tự khám phá).
   * **`Receive reward r_t and new state s_{t+1}`:** Môi trường thực thi $a_t$, trả về phần thưởng $r_t$ và trạng thái mới $s_{t+1}$.
   * **`t ← t + 1` và `T ← T + 1`:** Tăng bộ đếm bước cục bộ $t$ (con trỏ tiến sang $s_{t+1}$) và bộ đếm bước toàn cục $T$.
   * **Điều kiện dừng `until`:** Kết thúc rollout khi episode chạm trạng thái kết thúc (`terminal s_t`) **hoặc** đã chạy đủ $t_{\max}$ bước (ví dụ 5 hoặc 20 bước). *(Ở A2C, vòng lặp này chạy song song trên $N$ worker và đợi tất cả xong cùng lúc).*
10. **`R = 0 for terminal s_t; V(s_t, θ'_v) for non-terminal s_t // Bootstrap from last state`**
    * Khởi tạo giá trị lợi nhuận tương lai tại trạng thái dừng $s_t$ của rollout:
      * Nếu $s_t$ là trạng thái kết thúc (`terminal`): Không còn tương lai $\Rightarrow R = 0$.
      * Nếu $s_t$ chưa kết thúc (bị cắt ngang do chạm $t_{\max}$): Dùng Critic ước lượng giá trị phần thưởng tương lai còn lại $V(s_t, \theta'_v)$ (**Bootstrapping**).
11. **`for i ∈ {t - 1, ..., t_start} do`**
    * Duyệt ngược từ bước vừa thực hiện gần nhất ($t-1$) lùi về mốc bắt đầu ($t_{\text{start}}$) để tính lợi nhuận chiết khấu $n$-step cho từng bước một cách hiệu quả.
12. **`R ← r_i + γ R`**
    * Công thức truy hồi Bellman tính tổng phần thưởng chiết khấu từ bước $i$ trở về sau: $R_i = r_i + \gamma R_{i+1}$.
13. **`Accumulate gradients wrt θ': dθ ← dθ + ∇_{θ'} log π(a_i | s_i; θ')(R - V(s_i; θ'_v))`**
    * Cộng dồn gradient của mạng Actor tại bước $i$. Phần $(R - V(s_i; \theta'_v))$ là **Advantage**: nếu dương ($> 0$), đạo hàm đẩy xác suất chọn $a_i$ tăng lên; nếu âm ($< 0$), kéo xác suất chọn $a_i$ giảm xuống.
14. **`Accumulate gradients wrt θ'_v: dθ_v ← dθ_v + ∂(R - V(s_i; θ'_v))^2 / ∂θ'_v`**
    * Cộng dồn gradient của mạng Critic tại bước $i$ theo hướng giảm sai số bình phương (MSE) giữa dự đoán $V(s_i; \theta'_v)$ và mục tiêu $R$.
15. **`end for`**
    * Kết thúc tính toán và cộng dồn gradient cho toàn bộ đoạn rollout $[t_{\text{start}}, t-1]$.
16. **`Perform asynchronous update of θ using dθ and of θ_v using dθ_v.`**
    * *(Trong A3C gốc)* Mỗi luồng tự cập nhật trực tiếp $d\theta, d\theta_v$ vào bộ tham số toàn cục $(\theta, \theta_v)$ không cần chờ luồng khác (thường qua RMSProp/Adam dùng chung).
    * *(Trong A2C)* Chờ cả $N$ worker tính xong, **gom trung bình gradient** $\frac{1}{N}\sum_{k=1}^N d\theta^{(k)}$ và $\frac{1}{N}\sum_{k=1}^N d\theta_v^{(k)}$, rồi thực hiện **cập nhật đồng bộ một lần duy nhất** lên $(\theta, \theta_v)$.
17. **`until T > T_max`**
    * Tiếp tục vòng lặp huấn luyện cho đến khi tổng số bước tương tác toàn cục $T$ vượt quá ngưỡng tối đa $T_{\max}$.

---

## PHẦN 3: PHÂN TÍCH — ƯU, NHƯỢC ĐIỂM & SO SÁNH (2 điểm)

### 1. Ưu điểm và Nhược điểm của A2C

| Ưu điểm (Strengths) | Nhược điểm (Weaknesses) |
| :--- | :--- |
| **1. Giảm phương sai mạnh:** Dùng baseline $V(s)$ trong Advantage giúp triệt tiêu nhiễu nền của trạng thái, hội tụ mượt hơn nhiều so với REINFORCE. | **1. Tốn mẫu (Low Sample Efficiency):** Vì là thuật toán **On-policy**, dữ liệu rollout chỉ dùng cập nhật 1 lần rồi bỏ, không tái sử dụng được dữ liệu cũ như Replay Buffer. |
| **2. Không có *Stale Gradients* & tận dụng GPU tốt:** Cập nhật đồng bộ theo batch giúp tránh xung đột đạo hàm như A3C, dễ tái lập kết quả (reproducible) và tối ưu tính toán ma trận song song trên GPU. | **2. Nhạy với bước cập nhật quá lớn:** Không có cơ chế giới hạn độ thay đổi chính sách (`clip` hay Trust Region), nên nếu learning rate cao hoặc gặp batch nhiễu, chính sách có thể bị sụp đổ (*policy collapse*). |
| **3. Học chính sách ngẫu nhiên & đa dạng không gian hành động:** Xử lý tự nhiên cả hành động rời rạc (Softmax) lẫn liên tục (Gaussian), tự cân bằng khám phá–khai thác. | **3. Có độ chệch (Bias) ban đầu:** Vì dùng Bootstrapping $V(s_t)$ lúc mạng Critic chưa hội tụ tốt nên ước lượng Advantage ban đầu có độ chệch. |
| **4. Bộ nhớ nhẹ:** Không cần lưu Replay Buffer hàng trăm nghìn phần tử vì đã phá vỡ tương quan bằng $N$ môi trường song song. | **4. Cần điều chỉnh nhiều siêu tham số đồng thời:** Phải cân bằng tốc độ học Actor/Critic, độ dài $t_{\max}$ và trọng số entropy $\beta$. |

### 2. So sánh A2C với các thuật toán trước đó và tương tự

| Tiêu chí | REINFORCE (Tiền nhiệm) | DQN (Value-based) | A3C (Tiền thân trực tiếp) | **A2C** | PPO (Kế nhiệm) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Kiến trúc** | Chỉ có Actor ($\pi_\theta$) | Chỉ có Q-Network ($Q_\theta$) | Actor + Critic | **Actor + Critic** | Actor + Critic |
| **Cơ chế học** | On-policy, Monte Carlo | Off-policy, Replay Buffer | On-policy, $n$-step | **On-policy, $n$-step** | On-policy, GAE |
| **Cách cập nhật** | Cuối mỗi episode | Mini-batch ngẫu nhiên | Đa luồng **bất đồng bộ** | **Đa worker đồng bộ** | Đồng bộ + nhiều epoch/batch |
| **Hạn chế phương sai** | Kém (Phương sai rất cao) | Thấp (qua Target Net) | Tốt (nhưng dính *stale grad*) | **Tốt & ổn định hơn A3C** | Rất tốt (Clipped Objective) |
| **Hành động liên tục** | Có | Không (chỉ rời rạc) | Có | **Có** | Có |
| **Tính ổn định chính sách** | Thấp | Trung bình – Cao | Trung bình | **Trung bình – Cao** | **Rất cao** (nhờ `clip`) |

---

## PHẦN 4: ĐÁNH GIÁ — NỀN TẢNG TOÁN HỌC & ĐỀ XUẤT CẢI TIẾN (2 điểm)

### 1. Nền tảng toán học và ý nghĩa các công thức

1. **Định lý Gradient Chính sách (Policy Gradient Theorem — Sutton et al., 1999):**
   Mục tiêu là tìm $\theta$ cực đại hóa tổng thưởng kỳ vọng $J(\theta) = \mathbb{E}_{\tau \sim \pi_\theta}[R(\tau)]$. Vì không biết xác suất chuyển trạng thái $P(s' \mid s, a)$ của môi trường, ta dùng **thủ thuật đạo hàm logarit (Log-Derivative Trick)**:
   $$\nabla_\theta \pi_\theta(a \mid s) = \pi_\theta(a \mid s) \nabla_\theta \log \pi_\theta(a \mid s)$$
   Từ đó rút ra công thức không cần biết mô hình môi trường (**Model-free**):
   $$\nabla_\theta J(\theta) = \mathbb{E}_{\pi_\theta} \left[ \nabla_\theta \log \pi_\theta(a_t \mid s_t) Q^{\pi_\theta}(s_t, a_t) \right]$$
   *Ý nghĩa:* $\nabla_\theta \log \pi_\theta(a_t \mid s_t)$ là hướng làm tăng xác suất chọn hành động $a_t$, còn $Q(s_t, a_t)$ đóng vai trò trọng số khuếch đại bước nhảy theo độ tốt của hành động.

2. **Cơ sở toán học của Baseline & Chứng minh không làm chệch kỳ vọng (Unbiasedness):**
   Nếu trừ đi một hàm $b(s_t)$ chỉ phụ thuộc vào trạng thái $s_t$ (không phụ thuộc hành động $a_t$), phần kỳ vọng trừ đi luôn triệt tiêu bằng 0:
   $$\mathbb{E}_{a_t \sim \pi_\theta} \left[ \nabla_\theta \log \pi_\theta(a_t \mid s_t) b(s_t) \right] = b(s_t) \sum_{a_t} \nabla_\theta \pi_\theta(a_t \mid s_t) = b(s_t) \nabla_\theta \underbrace{\sum_{a_t} \pi_\theta(a_t \mid s_t)}_{= 1} = 0$$
   *Ý nghĩa:* Chọn $b(s_t) = V^\pi(s_t)$ cho ta hàm lợi thế $A^\pi(s_t, a_t) = Q^\pi(s_t, a_t) - V^\pi(s_t)$. Phép trừ này **giữ nguyên kỳ vọng đúng của gradient** nhưng **giảm phương sai cực mạnh** vì loại bỏ phần giá trị nền cố hữu của trạng thái $s_t$ (chỉ thưởng/phạt theo mức chênh lệch tương đối tốt hơn hay kém hơn trung bình).

3. **Liên hệ Bellman cho phép chỉ dùng 1 mạng Critic $V(s)$:**
   Theo phương trình kỳ vọng Bellman:
   $$Q^\pi(s_t, a_t) = \mathbb{E}\left[ r_t + \gamma V^\pi(s_{t+1}) \mid s_t, a_t \right]$$
   Mở rộng ra $n$ bước ta có ước lượng theo quỹ đạo mẫu: $Q(s_t, a_t) \approx R_t = \sum_{j=0}^{n-1} \gamma^j r_{t+j} + \gamma^n V(s_{t+n}; \theta_v)$. Nhờ vậy Critic **chỉ cần học hàm 1 biến $V(s_t; \theta_v)$** thay vì phải ước lượng $Q(s, a)$ cho mọi cặp trạng thái–hành động.

4. **Hồi quy giá trị Critic (Temporal-Difference / Bellman MSE Loss):**
   Gradient Critic $\frac{\partial (R_t - V(s_t; \theta_v))^2}{\partial \theta_v} = -2(R_t - V(s_t; \theta_v)) \nabla_{\theta_v} V(s_t; \theta_v)$ tối thiểu hóa khoảng cách bình phương giữa giá trị Critic dự đoán và mục tiêu $n$-step $R_t$ (xem $R_t$ là giá trị mục tiêu cố định — *semi-gradient* — để ổn định quá trình học).

5. **Lý thuyết thông tin — Điều chuẩn Entropy (Entropy Regularization):**
   $$H\big(\pi(\cdot \mid s; \theta)\big) = -\sum_{a \in \mathcal{A}} \pi(a \mid s; \theta) \log \pi(a \mid s; \theta)$$
   Entropy lớn khi các hành động có xác suất gần bằng nhau (độ bất định cao $\Rightarrow$ khám phá mạnh) và bằng 0 khi chính sách dồn 100% vào một hành động. Thêm $+\beta \nabla_\theta H$ vào cập nhật Actor ngăn mạng hội tụ sớm vào tối ưu cục bộ.

### 2. Đề xuất các hướng cải tiến cho A2C
1. **Dùng GAE (Generalized Advantage Estimation — Schulman et al., 2016):**
   Thay vì cố định độ dài $n$-step ($t_{\max}$), kết hợp toàn bộ các bước bằng trọng số mũ $\lambda \in [0, 1]$ với sai số TD $\delta_t^V = r_t + \gamma V(s_{t+1}) - V(s_t)$:
   $$\hat{A}_t^{\text{GAE}(\gamma, \lambda)} = \sum_{l=0}^{\infty} (\gamma \lambda)^l \delta_{t+l}^V$$
   $\Rightarrow$ Kiểm soát linh hoạt sự đánh đổi giữa Bias và Variance.
2. **Chuẩn hóa Advantage (Advantage Normalization) & Cắt tỉa Gradient (Gradient Clipping):**
   Chuẩn hóa $\hat{A}_t \leftarrow \frac{\hat{A}_t - \mu_A}{\sigma_A + \epsilon}$ trong từng batch và giới hạn chuẩn gradient (`max_grad_norm`, ví dụ $0.5$) để tránh nổ gradient khi thang đo reward thay đổi mạnh.
3. **Nâng cấp hàm mục tiêu Actor sang PPO (Clipped Surrogate Objective):**
   Giới hạn tỷ lệ thay đổi chính sách $r_t(\theta) = \frac{\pi_\theta(a_t \mid s_t)}{\pi_{\theta_{\text{old}}}(a_t \mid s_t)}$ trong khoảng $[1-\epsilon, 1+\epsilon]$ để chống sụp đổ chính sách và cho phép tái sử dụng dữ liệu batch qua nhiều epoch, nâng cao hiệu quả mẫu.
4. **Kết hợp Action Masking (nếu áp dụng cho bài toán rời rạc có ràng buộc hợp lệ):**
   Gán logit $= -\infty$ (xác suất $= 0$) cho các hành động vô nghĩa hoặc vi phạm ràng buộc tại trạng thái hiện tại, giúp thu hẹp không gian tìm kiếm và tăng tốc độ hội tụ.

---

## PHẦN 5: LIÊN HỆ LÝ THUYẾT VỚI DỰ ÁN `hr-agent` (THAM KHẢO KHI HỎI THỰC TẾ)

* **Hiện trạng trong mã nguồn dự án:** Bài toán 1 (Sàng lọc CV) cài đặt **DQN** (`dqnAgent.ts`, `CandidateScreeningEnv`), Bài toán 2 (Điều hướng kiểm chứng GitHub) đặc tả **PPO (Actor–Critic)** trong `MDP.md` kèm môi trường `GitHubVerificationEnv`; thuật toán **A2C** chưa cài đặt trong code.
* **Nếu áp dụng A2C ở dạng lý thuyết vào dự án:**
  * Phù hợp nhất với **Bài toán 2 (`GitHubVerificationEnv`)**: Trạng thái $s_t \in \mathbb{R}^{12}$, 5 hành động điều hướng rời rạc (`EXTRACT_PINNED`, `SWITCH_TAB_REPOS`, `READ_BIO_README`, `ABORT_ON_404`, `FINISH_AND_SUBMIT`), $\gamma = 0.99$. Actor xuất xác suất Softmax 5 hành động (kèm Action Masking tránh lặp lại thao tác), Critic ước lượng $V(s_t)$ để tính Advantage $A_t = R_t - V(s_t)$.
  * **Lý do không chọn A3C cho dự án này:** Phần RL của backend chạy bằng **TypeScript thuần trên Node.js** (đơn luồng event loop), kích thước vector trạng thái nhỏ (12 hoặc 24 chiều); chạy A3C đa luồng bất đồng bộ đòi hỏi `worker_threads` + `SharedArrayBuffer` phức tạp, dễ dính *stale gradients* và khó tái lập kết quả thực nghiệm hơn A2C/PPO.
