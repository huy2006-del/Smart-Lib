// Nội suy theo chiều dài cung để giữ khoảng cách đều ở bốn góc.
function ring(a: number, b: number) {
  const root = (x: number) => Math.sign(x) * Math.sqrt(Math.abs(x))
  let length = 0
  const points: { x: number; y: number; distance: number }[] = []
  for (let i = 0; i <= 720; i++) {
    const t = i * Math.PI / 360
    const x = a * root(Math.sin(t)), y = -b * root(Math.cos(t))
    if (i) length += Math.hypot(x - points[i - 1].x, y - points[i - 1].y)
    points.push({ x, y, distance: length })
  }
  return (phase: number) => {
    const d = (phase - Math.floor(phase)) * length
    let low = 0, high = 720
    while (high - low > 1) {
      const mid = (low + high) >> 1
      if (points[mid].distance < d) low = mid
      else high = mid
    }
    const p = points[low], q = points[high]
    const t = (d - p.distance) / (q.distance - p.distance)
    return [p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t]
  }
}

export interface Scene {
  ids: number[]
  grid: boolean
  paused: boolean
  shuffle: number
  hidden: boolean
}

export function animate(stage: HTMLElement, scene: { current: Scene }, notify: () => void) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const angles = [-16,12,-8,15,-13,9,-18,11,-6,17,-12,7]
  const items = Array.from(stage.querySelectorAll<HTMLButtonElement>('.fo-book'), (el, i) => ({
    el, angle: angles[i], seed: Math.sin(i * 91.7) * .5 + .5,
    p: [stage.clientWidth / 2, stage.clientHeight / 2, 0, 0, 0, 0, .15, 0, 0],
    v: Array(9).fill(0) as number[],
  }))
  let w = 0, h = 0, bw = 0, bh = 0, path: ReturnType<typeof ring>
  const copy = stage.parentElement!.querySelector<HTMLElement>('.fo-copy')!
  let halfWidth = 0, halfHeight = 0
  const resize = () => {
    w = stage.clientWidth
    h = stage.clientHeight
    bw = items[0].el.offsetWidth
    bh = items[0].el.offsetHeight
    halfWidth = copy.offsetWidth / 2
    halfHeight = copy.offsetHeight / 2
    path = ring(w / 2 - bw * .73, h / 2 - bh * .64)
  }
  resize()
  const observer = new ResizeObserver(resize)
  observer.observe(stage)
  observer.observe(copy)
  let phase = .04, speed = 0, mx = 0, my = 0, hover = -1
  let drag = -1, pointer = -1, startX = 0, startY = 0, lastX = 0, lastY = 0
  let vx = 0, vy = 0, moved = false, lastTime = 0
  const abort = new AbortController()
  const options = { signal: abort.signal }
  stage.addEventListener('wheel', e => {
    if (scene.current.grid || reduced.matches || e.ctrlKey || stage.scrollHeight > h) return
    e.preventDefault()
    speed += Math.max(-120, Math.min(120, e.deltaY)) * .00009
  }, { ...options, passive: false })
  stage.addEventListener('pointerdown', e => {
    if (e.button || pointer !== -1) return
    const target = (e.target as Element).closest<HTMLButtonElement>('.fo-book')
    drag = items.findIndex(o => o.el === target)
    if (drag < 0 && (scene.current.grid || e.pointerType === 'touch')) return
    pointer = e.pointerId
    startX = lastX = e.clientX
    startY = lastY = e.clientY
    vx = vy = 0
    moved = false
    lastTime = e.timeStamp
    ;(target ?? stage).setPointerCapture(pointer)
  }, options)
  stage.addEventListener('pointermove', e => {
    const rect = stage.getBoundingClientRect()
    if (e.pointerType === 'mouse') {
      mx = (e.clientX - rect.left) / w - .5
      my = (e.clientY - rect.top) / h - .5
      hover = items.findIndex(o => o.el.contains(e.target as Node))
    }
    if (e.pointerId !== pointer) return
    const dt = Math.max(8, e.timeStamp - lastTime)
    vx = (e.clientX - lastX) * 16 / dt
    vy = (e.clientY - lastY) * 16 / dt
    moved ||= Math.hypot(e.clientX - startX, e.clientY - startY) >= 6
    if (drag < 0 && moved) phase += (e.clientX - lastX) / (2 * w)
    lastX = e.clientX
    lastY = e.clientY
    lastTime = e.timeStamp
  }, options)
  stage.addEventListener('pointerleave', () => { mx = my = 0; hover = -1 }, options)
  const release = (e: PointerEvent) => {
    if (pointer !== e.pointerId) return
    if (drag >= 0 && moved) {
      const v = items[drag].v
      v[0] = Math.max(-3500, Math.min(3500, vx * 60))
      v[1] = Math.max(-3500, Math.min(3500, vy * 60))
      notify()
    }
    pointer = drag = -1
  }
  stage.addEventListener('pointerup', release, options)
  stage.addEventListener('pointercancel', release, options)
  stage.addEventListener('click', e => {
    if (moved && e.detail) e.stopPropagation()
    moved = false
  }, { ...options, capture: true })

  const stiffness = [120,120,140,160,160,120,170,90,110]
  const damping = [17,17,20,18,18,15,21,19,20]
  let frame = 0, last = performance.now(), time = 0, elapsed = 0, shuffle = 0, grid = false
  function tick(now: number) {
    frame = requestAnimationFrame(tick)
    const dt = Math.max(0, Math.min(.033, (now - last) / 1000))
    last = now
    const s = scene.current
    if (s.hidden || !w || !h) return
    const still = reduced.matches
    elapsed += dt
    const small = w < 760
    if (!still && !s.paused && !s.grid && pointer < 0 && hover < 0 && !stage.querySelector(':focus-visible')) {
      time += dt
      phase += (speed * 60 + .035) * dt / (2 * Math.PI)
    }
    speed *= .93 ** (dt * 60)
    const cols = small ? 3 : 6
    const rows = Math.ceil(s.ids.length / cols)
    const cell = Math.min(w / cols, bw * 1.65)
    const row = Math.min((h - 12) / rows, bh * 1.4)
    const gridScale = Math.min(1, cell * .77 / bw, row * .83 / bh)
    if (shuffle !== s.shuffle) phase += .16
    items.forEach(({ el, p, v, seed }, i) => {
      const k = s.ids.indexOf(i)
      if (!still && elapsed < .25 + i * .07) return
      if (shuffle !== s.shuffle || grid !== s.grid) {
        v[5] += (Math.random() - .5) * 430
        v[2] += 700
        if (shuffle !== s.shuffle) items[i].angle = Math.random() * 36 - 18
      }
      if (k < 0 && p[7] < .001) { el.style.opacity = '0'; return }
      const hot = (hover === i || el.matches(':focus-visible')) && pointer === -1 && k >= 0
      const dx = still ? 0 : mx, dy = still ? 0 : my
      const depth = .6 + seed * .8
      let [x,y] = path(phase + k / Math.max(1,s.ids.length))
      let tilt = items[i].angle + Math.sin(time * .7 + i) * 3
      let scale = 1
      if (s.grid) {
        const count = Math.min(cols, s.ids.length - Math.floor(k / cols) * cols)
        x = (k % cols - (count - 1) / 2) * cell - dx * 5
        y = (Math.floor(k / cols) - (rows - 1) / 2) * row - dy * 4
        scale = gridScale
        tilt = 0
      } else {
        x -= dx * depth * (small ? 8 : 28)
        y += Math.sin(time * .7 + i * 1.7) * 4 - dy * depth * 16
        const dist = Math.hypot(x - dx * w, y - dy * h)
        if (!hot && dist > 0 && dist < bw * 1.25) {
          const push = (bw * 1.25 - dist) * .15 / dist
          x += (x - dx * w) * push
          y += (y - dy * h) * push
        }
        // Giữ bìa nghiêng ngoài vùng chữ, thu nhỏ dần khi kệ sát mép.
        const horizontal = Math.min(1, Math.max(0, (halfWidth + bw * 1.35 - Math.abs(x)) / (bw * .65)))
        const vertical = Math.min(1, Math.max(0, (halfHeight + bh * 1.35 - Math.abs(y)) / (bh * .65)))
        const sx = Math.min(1, (w/2 - halfWidth - 10) / (1.34*bw))
        const sy = Math.min(1, (h/2 - halfHeight - 15) / (1.25*bh))
        scale = Math.max(.55, Math.min(1 - horizontal * (1-sy), 1 - vertical * (1-sx)))
        if (small) {
          const edge = Math.max(Math.abs(x), halfWidth + bw * scale * .68 + 6)
          x += (Math.sign(x) * edge - x) * vertical
        } else {
          const edge = Math.max(Math.abs(y), halfHeight + bh * scale * .64 + 10)
          y += (Math.sign(y) * edge - y) * horizontal
        }
      }
      const target = [x + w/2, k < 0 ? h + bh : y + h/2, hot ? 70 : seed * 10,
        -dy * 16, dx * 22 - (s.grid ? 0 : 9), k < 0 ? 80 : tilt * (hot ? .45 : 1),
        scale * (hot ? 1.07 : 1), k < 0 ? 0 : 1, hot ? .06 : 0]
      const held = drag === i && moved
      if (held) {
        const rect = stage.getBoundingClientRect()
        target.splice(0,7,lastX-rect.left,lastY-rect.top,110,-vy*3,vx*3,tilt+vx*2.2,1.1)
      }
      for (let j=0; j<p.length; j++) {
        if (still || held) { p[j] = target[j]; v[j] = 0; continue }
        for (let n=0;n<4;n++) {
          v[j] += ((target[j]-p[j])*stiffness[j] - v[j]*damping[j])*dt/4
          p[j] += v[j]*dt/4
        }
      }
      const [px,py,z,rx,ry,rz,size,opacity,open] = p
      el.style.transform = `translate3d(${px-bw/2}px,${py-bh/2}px,${z}px) rotateZ(${rz}deg) rotateX(${rx}deg) rotateY(${ry}deg) scale(${size})`
      el.style.zIndex = String(Math.round(z))
      el.style.opacity = String(Math.min(1,opacity))
      el.style.setProperty('--turn', -158 * open + 'deg')
      el.style.setProperty('--shine', ry * 4 + '%')
      el.style.setProperty('--lift', 10 + z * .24 + 'px')
    })
    shuffle = s.shuffle
    grid = s.grid
  }
  frame = requestAnimationFrame(tick)
  return () => { abort.abort(); observer.disconnect(); cancelAnimationFrame(frame) }
}
