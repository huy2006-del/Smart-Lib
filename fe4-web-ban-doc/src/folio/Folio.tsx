import { useCallback, useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import { ArrowRight, ArrowUpRight, Bookmark, ArrowLeft, ChevronLeft, ChevronRight, Search, X, Orbit, LayoutGrid, Pause, Play, MousePointer2 } from 'lucide-react'
import { books, categories, normalize, type Book } from './books'
import { animate } from './orbit'
import './folio.css'

const admin = false
const shelfKey = admin ? 'smartlib.folio.staff' : 'smartlib.folio.reader'

function savedBooks(): number[] {
  try {
    const ids = JSON.parse(localStorage.getItem(shelfKey) ?? '[]')
    return books.filter(b => Array.isArray(ids) && ids.includes(b.id)).map(b => b.id)
  } catch { return [] }
}

function Cover({ book }: { book: Book }) {
  return <img src={`/folio/${book.id}.webp`} alt="" draggable={false} style={{ backgroundColor: book.cover }} />
}

function Hardcover({ book }: { book: Book }) {
  return <span aria-hidden="true" className="fo-volume" style={{ '--spine': book.spine, '--end': book.end } as CSSProperties}>
    <span className="fo-back" /><span className="fo-spine" />
    <span className="fo-edge" /><span className="fo-top" /><span className="fo-bottom" />
    <span className="fo-page">
      <small>{categories[book.category]}</small><strong>{book.title}</strong>
      <span>{book.note}</span><small>{book.author} · {book.year}</small>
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
  const [category, setCategory] = useState('')
  const [menu, setMenu] = useState('')
  const [cursor, setCursor] = useState(0)
  const [grid, setGrid] = useState(false)
  const [paused, setPaused] = useState(false)
  const [shuffle, setShuffle] = useState(0)
  const [mini, setMini] = useState(1)
  const [saved, setSaved] = useState(savedBooks)
  const [selected, setSelected] = useState<Book | null>(null)
  const [fromShelf, setFromShelf] = useState(false)
  const [open, setOpen] = useState(false)
  const [toast, setToast] = useState('')
  const [tip, setTip] = useState({ text: '', x: 0, y: 0 })
  const stage = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const shelf = useRef<HTMLButtonElement>(null)
  const timer = useRef(0)
  const term = normalize(query.trim())
  const matches = books.filter(b => (!category || category === b.category) &&
    normalize([b.title,b.author,b.category,categories[b.category]].join(' ')).includes(term))
  const list = menu === 'shelf' ? books.filter(b => saved.includes(b.id)) : matches
  const scene = useRef({ ids: [] as number[], grid, paused, shuffle, hidden: false })
  useEffect(() => {
    scene.current = { ids: matches.map(b => b.id), grid, paused, shuffle, hidden: !!selected || login }
  })
  const message = useCallback((text: string) => {
    setToast(text)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 1800)
  }, [])
  useEffect(() => {
    const stop = animate(stage.current!, scene, () => message('Sách đã về kệ'))
    return () => { stop(); clearTimeout(timer.current) }
  }, [message])
  useEffect(() => {
    if (paused || grid || login || selected || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = setInterval(() => setMini(m => (m + 1) % books.length), 2600)
    return () => clearInterval(id)
  }, [paused, grid, login, selected])
  useEffect(() => {
    setOpen(false)
    if (!selected) return
    const id = setTimeout(() => setOpen(true), 650)
    return () => clearTimeout(id)
  }, [selected])

  function show(b: Book, shelfMode = false) {
    setFromShelf(shelfMode)
    setMenu('')
    setTip({ text: '', x: 0, y: 0 })
    setSelected(b)
  }
  function step(delta: number) {
    const group = fromShelf ? books : matches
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
    setSaved(next)
    try { localStorage.setItem(shelfKey, JSON.stringify(next)) }
    catch { message('Chỉ lưu được trong phiên này') }
    const target = shelf.current, cover = document.querySelector<HTMLImageElement>('.fo-preview img')
    if (remove || !target || !cover || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const a = cover.getBoundingClientRect(), z = target.getBoundingClientRect()
    const clone = cover.cloneNode() as HTMLImageElement
    clone.className = 'fo-fly'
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
      <div className="fo-finder">
        <Search size={19} />
        <input ref={input} placeholder="Tìm sách, tác giả, chủ đề…" aria-label="Tìm trong bộ sưu tập"
          role="combobox" aria-expanded={menu === 'search'} aria-controls="fo-results"
          aria-activedescendant={menu === 'search' && list[cursor] ? 'fo-' + cursor : undefined}
          value={query} onFocus={() => setMenu('search')} onClick={() => setMenu('search')}
          onChange={e => { setQuery(e.target.value); setMenu('search'); setCursor(0) }}
          onKeyDown={e => {
            if (e.key === 'Tab') setMenu('')
            if (e.key === 'Enter' && matches[cursor]) {
              e.preventDefault()
              show(matches[cursor])
            }
            if (['ArrowDown','ArrowUp'].includes(e.key) && matches.length) {
              e.preventDefault()
              setMenu('search')
              const n = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
              setCursor(n)
              document.getElementById('fo-'+n)?.scrollIntoView({block:'nearest'})
            }
          }} />
        {query ? <button aria-label="Xóa tìm kiếm" onClick={() => {setQuery(''); setCursor(0); setMenu('')}}><X size={16}/></button> : <kbd>/</kbd>}
      </div>
      <div className="fo-actions">
        <button ref={shelf} className="fo-shelf" aria-label={'Kệ sách, ' + saved.length + ' cuốn'} aria-expanded={menu === 'shelf'}
          onClick={() => setMenu(menu === 'shelf' ? '' : 'shelf')}><Bookmark size={18}/><span>Kệ sách</span> {saved.length}</button>
        <button className="fo-dark" onClick={() => {setMenu(''); if (onBack) onBack(); else setLogin(true)}}>
          {onBack ? <><ArrowLeft size={17}/> Trở lại</> : <>Đăng nhập <ArrowUpRight size={17}/></>}
        </button>
      </div>
      {menu && <div id="fo-results" className={'fo-list ' + menu} role="listbox" aria-label={menu === 'shelf' ? 'Kệ sách' : 'Kết quả'}
        onPointerDown={e => e.stopPropagation()}>
        {!list.length && <p>{menu === 'shelf' ? 'Mở một cuốn sách rồi chọn “Lưu vào kệ”.' : 'Không tìm thấy sách phù hợp.'}</p>}
        {list.map((b,i) => {
          const pos = menu === 'search' && term ? normalize(b.title).indexOf(term) : -1
          return <button role="option" id={'fo-'+i} aria-selected={menu === 'search' && cursor === i} key={b.id}
            onClick={() => show(b, menu === 'shelf')}>
            <Cover book={b}/><span>{pos < 0 ? b.title : <>{b.title.slice(0,pos)}<mark>{b.title.slice(pos,pos+term.length)}</mark>{b.title.slice(pos+term.length)}</>}
              <small>{b.author} · {categories[b.category]}</small></span>
          </button>
        })}
      </div>}
    </div>
    <div className="fo-body">
      <div className="fo-copy">
        {!grid && <>
          <h1>{admin ? 'Một thư viện,' : 'Mỗi cuốn sách,'}<br/>{admin ? 'ngàn' : 'một'}{' '}
            <button className="fo-mini" aria-label="Đảo sách" onClick={() => { setShuffle(n=>n+1); message('Đã đảo sách') }}>
              <span key={mini}><Cover book={books[mini]}/></span>
            </button>{' '}{admin ? 'kết nối.' : 'thế giới.'}
          </h1>
          <p>Khám phá 12 cuốn sách về nghệ thuật thiết kế.</p>
        </>}
        <button className="fo-dark fo-cta" onClick={() => setGrid(!grid)}>
          {grid ? 'Trở về quỹ đạo' : 'Xem bộ sưu tập'}<ArrowRight size={19}/>
        </button>
        <div className="fo-chips">
          {Object.entries(categories).map(([id,name]) => <button key={id} aria-pressed={category === id}
            onClick={() => {setCategory(category === id ? '' : id);setCursor(0)}}>
            {name} <small>{books.filter(b=>b.category===id).length}</small>
          </button>)}
        </div>
        {!matches.length && <button className="fo-reset" onClick={()=>{setQuery('');setCategory('');setCursor(0)}}>Không có kết quả · Xóa bộ lọc</button>}
      </div>
      <div className="fo-stage" ref={stage}>
        {books.map(b => <button key={b.id} className="fo-book" aria-label={b.title + ' — ' + b.author}
          disabled={!matches.includes(b)} onClick={() => show(b)}
          onPointerMove={e => {if(e.pointerType === 'mouse')setTip({text:e.buttons ? '' : b.title+' · '+b.author,x:e.clientX,y:e.clientY})}}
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
          <small>{categories[selected.category]} · {selected.year}</small>
          <h2>{selected.title}</h2>
          <p>{selected.author}</p>
          <div>{selected.pages} trang · {selected.score}/5 điểm</div>
          <p>{selected.note}</p>
          <button className="fo-dark" onClick={()=>setOpen(!open)}>{open?'Xem bìa':'Đọc thử'}</button>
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
