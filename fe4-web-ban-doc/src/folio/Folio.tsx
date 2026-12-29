import { useCallback, useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import { ArrowRight, ArrowUpRight, Bookmark, ArrowLeft, ChevronLeft, ChevronRight, Search, X, Orbit, LayoutGrid, Pause, Play, MousePointer2 } from 'lucide-react'
import { normalize, pageSize, useCatalog, useAvailability, type Book } from './books'
import { phienHienTai } from '../chung/api'
import { animate } from './orbit'
import './folio.css'

const admin = false
function savedBooks(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(ids) ? ids.filter(id => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id)) : []
  } catch { return [] }
}

function Cover({ book }: { book: Book }) {
  if (book.illustration) return <img src={book.illustration} alt="" draggable={false} />
  return <span className="fo-catalog-cover" style={{backgroundColor:book.cover}}>
    <small>SMART-LIB</small><strong>{book.title}</strong><small>{book.author}</small>
  </span>
}

function Hardcover({ book }: { book: Book }) {
  return <span aria-hidden="true" className="fo-volume" style={{ '--spine': book.spine, '--end': book.end } as CSSProperties}>
    <span className="fo-back" /><span className="fo-spine" />
    <span className="fo-edge" /><span className="fo-top" /><span className="fo-bottom" />
    <span className="fo-page">
      <small>{book.category}</small><strong>{book.title}</strong>
      <span>{book.note}</span><small>{book.author}{book.year && ' · ' + book.year}</small>
    </span>
    <span className="fo-lid"><span className="fo-front"><Cover book={book} /></span><span className="fo-inside" /></span>
  </span>
}

function Modal({ label, close, children, login = false }: {
  label: string; close: () => void; children: ReactNode; login?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className={login ? 'fo-login' : 'fo-focus'} aria-label={label}
    onCancel={close} onClick={e => { if (e.target === e.currentTarget) close() }}>
    <button className="fo-close" aria-label="Đóng" onClick={close}><X /></button>
    {children}
  </dialog>
}

interface Props { children?: ReactNode; onBack?: () => void; autoLogin?: boolean }

export function Folio({ children, onBack, autoLogin = false }: Props) {
  const [login, setLogin] = useState(autoLogin)
  const [query, setQuery] = useState('')
  const active = !!onBack
  const shelfKey = (admin ? 'smartlib.folio.staff.' : 'smartlib.folio.reader.') + phienHienTai()?.user.id
  const [page, setPage] = useState(1)
  const [refresh, setRefresh] = useState(0)
  const [onShelf, setOnShelf] = useState(false)
  const [menu, setMenu] = useState('')
  const [cursor, setCursor] = useState(0)
  const [grid, setGrid] = useState(false)
  const [paused, setPaused] = useState(false)
  const [shuffle, setShuffle] = useState(0)
  const [mini, setMini] = useState(1)
  const [saved, setSaved] = useState(() => savedBooks(shelfKey))
  const [selected, setSelected] = useState<Book | null>(null)
  const [open, setOpen] = useState(false)
  const [toast, setToast] = useState('')
  const [tip, setTip] = useState({ text: '', x: 0, y: 0 })
  const stage = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const shelf = useRef<HTMLButtonElement>(null)
  const timer = useRef(0)
  const term = normalize(query.trim())
  const { books, total, loading, error } = useCatalog(active, query, page, onShelf ? saved : null, refresh)
  const stock = useAvailability(selected?.id)
  useEffect(() => {
    const reload = () => setRefresh(n => n + 1)
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [])
  const scene = useRef({ ids: [] as number[], grid, paused, shuffle, hidden: false })
  useEffect(() => {
    scene.current = { ids: books.map((_, i) => i), grid, paused, shuffle, hidden: !!selected || login }
  })
  const message = useCallback((text: string) => {
    setToast(text)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 1800)
  }, [])
  useEffect(() => {
    if (!books.length) return
    const stop = animate(stage.current!, scene, () => message('Sách đã về kệ'))
    return () => { stop(); clearTimeout(timer.current) }
  }, [message, books])
  useEffect(() => {
    if (books.length < 2 || paused || grid || login || selected || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = setInterval(() => setMini(m => (m + 1) % books.length), 2600)
    return () => clearInterval(id)
  }, [paused, grid, login, selected, books.length])
  useEffect(() => {
    setOpen(false)
    if (!selected) return
    const id = setTimeout(() => setOpen(true), 650)
    return () => clearTimeout(id)
  }, [selected])

  function show(b: Book) {
    if (!active) { setLogin(true); return }
    setMenu('')
    setTip({ text: '', x: 0, y: 0 })
    setSelected(b)
  }
  function step(delta: number) {
    const group = books
    if (!group.length) return
    const index = group.findIndex(b => b.id === selected?.id)
    setSelected(group[(index + delta + group.length) % group.length])
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (login || e.defaultPrevented) return
      if (selected) {
        if (e.key === 'ArrowLeft') step(-1)
        if (e.key === 'ArrowRight') step(1)
      } else if (e.key === 'Escape') {
        if (menu) setMenu('')
        else onBack?.()
      }
      else if (e.key === '/' && document.activeElement !== input.current) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  function save(b: Book) {
    const remove = saved.includes(b.id)
    const next = remove ? saved.filter(id => id !== b.id) : [...saved,b.id]
    if (onShelf && next.length <= (page - 1) * pageSize) setPage(Math.max(1, page - 1))
    setSaved(next)
    try { localStorage.setItem(shelfKey, JSON.stringify(next)) }
    catch { message('Chỉ lưu được trong phiên này') }
    const target = shelf.current, cover = document.querySelector<HTMLElement>('.fo-preview .fo-catalog-cover')
    if (remove || !target || !cover || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const a = cover.getBoundingClientRect(), z = target.getBoundingClientRect()
    const clone = cover.cloneNode(true) as HTMLElement
    clone.classList.add('fo-fly')
    clone.style.left = a.left + 'px'
    clone.style.top = a.top + 'px'
    cover.closest('dialog')?.append(clone)
    const dx = z.left + z.width/2 - a.left, dy = z.top + z.height/2 - a.top
    const flight = clone.animate([{transform:'none'}, {transform:`translate(${dx*.45}px,${dy*.7-60}px) rotate(20deg) scale(.65)`},
      {transform:`translate(${dx}px,${dy}px) rotate(45deg) scale(.08)`}], { duration:900, easing:'ease-in-out' })
    flight.onfinish = () => {
      clone.remove()
      target.animate([{transform:'none'}, {transform:'scale(1.12)'},{transform:'none'}],300)
    }
  }

  const marked = selected && saved.includes(selected.id)
  return <div className={'folio' + (grid ? ' fo-grid' : '')}
    onPointerDown={e => { if (!(e.target as Element).closest('.fo-finder,.fo-shelf')) setMenu('') }}>
    <div className="fo-bar" aria-hidden={login || !!selected}>
      <div className="fo-brand"><img className="uth-logo" src="/uth.png" alt="UTH" /><span>Smart-Lib<small>{admin ? 'Quản trị' : 'Bạn đọc'}</small></span></div>
      <div className="fo-finder" style={{visibility: active ? undefined : 'hidden'}}>
        <Search size={19} />
        <input ref={input} placeholder="Tìm sách, tác giả, chủ đề…" aria-label="Tìm trong bộ sưu tập"
          role="combobox" aria-expanded={menu === 'search'} aria-controls="fo-results"
          aria-activedescendant={menu === 'search' && books[cursor] ? 'fo-' + cursor : undefined}
          value={query} onFocus={() => setMenu('search')} onClick={() => setMenu('search')}
          onChange={e => { setOnShelf(false); setPage(1); setQuery(e.target.value); setMenu('search'); setCursor(0) }}
          onKeyDown={e => {
            if (e.key === 'Tab') setMenu('')
            if (e.key === 'Enter' && books[cursor]) {
              e.preventDefault()
              show(books[cursor])
            }
            if (['ArrowDown','ArrowUp'].includes(e.key) && books.length) {
              e.preventDefault()
              setMenu('search')
              const n = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + books.length) % books.length
              setCursor(n)
              document.getElementById('fo-'+n)?.scrollIntoView({block:'nearest'})
            }
          }} />
        {query ? <button aria-label="Xóa tìm kiếm" onClick={() => {setPage(1); setQuery(''); setCursor(0); setMenu('')}}><X size={16}/></button> : <kbd>/</kbd>}
      </div>
      <div className="fo-actions">
        {active && <button ref={shelf} className="fo-shelf" aria-label={'Kệ sách, ' + saved.length + ' cuốn'} aria-pressed={onShelf}
          title="Kệ riêng lưu trên thiết bị này"
          onClick={() => {setOnShelf(!onShelf); setPage(1); setQuery(''); setMenu(''); setCursor(0)}}><Bookmark size={18}/><span>{onShelf ? 'Tất cả sách' : 'Kệ sách'}</span> {saved.length}</button>}
        <button className="fo-dark" onClick={() => {setMenu(''); if (onBack) onBack(); else setLogin(true)}}>
          {onBack ? <><ArrowLeft size={17}/> Trở lại</> : <>Đăng nhập <ArrowUpRight size={17}/></>}
        </button>
      </div>
      {menu && <div id="fo-results" className={'fo-list ' + menu} role="listbox" aria-label={onShelf ? 'Kệ sách' : 'Kết quả'}
        onPointerDown={e => e.stopPropagation()}>
        {!books.length && <p>{loading ? 'Đang tìm…' : error || 'Không tìm thấy sách phù hợp.'}</p>}
        {books.map((b,i) => {
          const pos = menu === 'search' && term ? normalize(b.title).indexOf(term) : -1
          return <button role="option" id={'fo-'+i} aria-selected={menu === 'search' && cursor === i} key={b.id}
            onClick={() => show(b)}>
            <Cover book={b}/><span>{pos < 0 ? b.title : <>{b.title.slice(0,pos)}<mark>{b.title.slice(pos,pos+term.length)}</mark>{b.title.slice(pos+term.length)}</>}
              <small>{b.author} · {b.category}</small></span>
          </button>
        })}
      </div>}
    </div>
    <div className="fo-body">
      <div className="fo-copy">
        {!grid && <>
          <h1>{admin ? 'Một thư viện,' : 'Mỗi cuốn sách,'}<br/>{admin ? 'ngàn' : 'một'}{' '}
            <button className="fo-mini" aria-label="Đảo sách" onClick={() => { setShuffle(n=>n+1); message('Đã đảo sách') }}>
              {books.length > 0 ? <span key={mini}><Cover book={books[mini % books.length]}/></span> : '·'}
            </button>{' '}{admin ? 'kết nối.' : 'thế giới.'}
          </h1>
          {!active && <p>Đăng nhập để tra cứu sách và xem số bản còn tại từng cơ sở.</p>}
        </>}
        {active && <p role="status">{loading ? 'Đang tải…' : error || (onShelf ? 'Kệ trên thiết bị · ' : 'Thư viện · ') + total + ' đầu sách'}</p>}
        <button className="fo-dark fo-cta" onClick={() => {
          if (!active) setLogin(true)
          else if (error) setRefresh(n => n+1)
          else setGrid(!grid)
        }}>
          {!active ? 'Vào thư viện' : error ? 'Thử lại' : grid ? 'Trở về quỹ đạo' : 'Xem bộ sưu tập'}<ArrowRight size={19}/>
        </button>
        {active && (total > pageSize || page > 1) && <div className="fo-chips fo-pages">
          <button aria-label="Trang trước" disabled={page <= 1} onClick={()=>{setPage(page-1); setCursor(0); setMenu('')}}><ChevronLeft/></button>
          {page} / {Math.max(page, Math.ceil(total/pageSize))}
          <button aria-label="Trang sau" disabled={page * pageSize >= total} onClick={()=>{setPage(page+1); setCursor(0); setMenu('')}}><ChevronRight/></button>
        </div>}
        {active && !loading && !error && !books.length && <button className="fo-reset" onClick={()=>{setQuery(''); setOnShelf(false);setPage(1);setCursor(0)}}>{onShelf ? 'Kệ trống · Xem danh mục' : 'Không có kết quả · Xóa bộ lọc'}</button>}
      </div>
      <div className="fo-stage" ref={stage}>
        {books.map(b => <button key={b.id} className="fo-book" aria-label={active ? b.title + ' — ' + b.author : 'Mở thư viện'}
          tabIndex={active ? 0 : -1} onClick={() => show(b)}
          onPointerMove={e => {if(active && e.pointerType === 'mouse')setTip({text:e.buttons ? '' : b.title+' · '+b.author,x:e.clientX,y:e.clientY})}}
          onPointerLeave={()=>setTip({text:'',x:0,y:0})}>
          <Hardcover book={b}/>
        </button>)}
      </div>
    </div>
    <div className="fo-foot">
      <span><MousePointer2 size={16}/> Kéo để thả · Cuộn để xoay · Nhấn để mở</span>
      <div>
        <button aria-label={paused?'Tiếp tục xoay':'Tạm dừng xoay'} disabled={grid} onClick={()=>setPaused(!paused)}>{paused?<Play size={16}/>:<Pause size={16}/>}</button>
        <button aria-pressed={!grid} onClick={()=>setGrid(false)}><Orbit size={17}/> Quỹ đạo</button>
        <button aria-pressed={grid} onClick={()=>setGrid(true)}><LayoutGrid size={16}/> Lưới</button>
      </div>
    </div>
    {tip.text && !menu && <span className="fo-tip" style={{left:Math.min(tip.x+16,innerWidth-280),top:Math.min(tip.y+16,innerHeight-70)}}>{tip.text}</span>}
    {toast && <span className="fo-toast" role="status">{toast}</span>}
    {login && <Modal label="Đăng nhập Smart-Lib" login close={()=>setLogin(false)}>{children}</Modal>}
    {selected && <Modal label={selected.title} close={()=>setSelected(null)}>
      <div className="fo-detail">
        <button aria-label={open?'Đóng bìa':'Mở bìa'} className={'fo-preview'+(open?' opened':'')} onClick={()=>setOpen(!open)}>
          <Hardcover book={selected}/>
        </button>
        <article aria-live="polite">
          <small>{selected.category}{selected.year && ' · ' + selected.year}</small>
          <h2>{selected.title}</h2>
          <p>{selected.author}</p>
          <p>{[selected.publisher, selected.isbn && 'ISBN ' + selected.isbn].filter(Boolean).join(' · ')}</p>
          <div className="fo-stock">
            {!stock.data ? stock.error || 'Đang tải tồn kho…' : <>
              {!stock.data.availability.length && 'Chưa có bản sách.'}
              {stock.data.availability.map(a => {
                const codes = stock.data!.shelves.filter(s=>s.campus_id===a.campus_id && s.status==='AVAILABLE').map(s=>s.shelf_code).filter(Boolean)
                return <section key={a.campus_id}><b>{a.name}</b> · Còn {a.available}/{a.total}
                  {codes.length > 0 && ' · Kệ ' + [...new Set(codes)].join(', ')}</section>
              })}
              <section>Đang chờ đặt trước · {stock.data.waiting_reservations}</section>
            </>}
          </div>
          {!admin && <button className="fo-dark" onClick={()=>{location.hash='/dat-truoc/' + selected.id; onBack?.()}}>Xem và đặt trước</button>}
          <button aria-pressed={!!marked} onClick={()=>save(selected)}><Bookmark size={17}/>{marked?'Đã lưu trên kệ':'Lưu vào kệ'}</button>
        </article>
      </div>
      <div className="fo-steps">
        <button aria-label="Sách trước" onClick={()=>step(-1)}><ChevronLeft/></button>
        <button aria-label="Sách sau" onClick={()=>step(1)}><ChevronRight/></button>
      </div>
    </Modal>}
  </div>
}
