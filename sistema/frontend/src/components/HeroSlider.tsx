import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type TouchEvent as ReactTouchEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Badge } from './ui/badge'
import { buttonVariants } from './ui/button'
import { surfaceClasses } from './ui/surface'
import { buildOverlayGradient } from '../utils/homeCategories'
import { cmsAPI } from '../services/api'
import { BannerImage } from './BannerImage'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'
import {
  BANNER_ALIGN_CLASSES,
  BANNER_DESCRIPTION_ALIGN_CLASSES,
  BANNER_DESCRIPTION_CLAMP,
  BANNER_TITLE_CLAMP,
  bannerHasText,
  type BannerAlign,
} from '../utils/bannerCardLayout'

export type HeroSlideAlign = BannerAlign

export interface HeroSlideCMS {
  id: string
  /** Pode vir vazio: banner "so imagem" (a arte ja traz o texto). */
  title: string
  /** Descricao da imagem pra leitor de tela (nome do banner no admin). */
  alt?: string | null
  tag?: string | null
  description?: string | null
  ctaLabel?: string | null
  imageUrl: string
  /** Arte alternativa para telas < 768px. Sem ela, usa a de desktop. */
  mobileImageUrl?: string | null
  link?: string | null
  sponsorName?: string | null
  overlayColor?: string | null
  /** Segundos que este slide fica na tela antes de avancar. */
  displayDuration?: number
  align?: HeroSlideAlign
  active?: boolean
  order?: number
}

// Usado quando o banner nao tem displayDuration configurado no admin.
const DEFAULT_DISPLAY_SECONDS = 5
// Abaixo disso conta como toque/clique, nao arrasto -- deixa o link/CTA
// clicavel normalmente em vez de sempre interpretar como swipe.
const SWIPE_THRESHOLD_PX = 40
const TOUCH_SWIPE_THRESHOLD_PX = 35
// Quanto do arrasto passa pra tela quando nao ha card do outro lado (primeiro
// slide puxado pra direita, ultimo puxado pra esquerda). Sem isso o track
// mostraria o vazio ao lado da faixa.
const EDGE_RESISTANCE = 0.35

// Mesma escala do PromoBanner (Home.tsx) -- os dois sao o mesmo tipo de card
// e apareciam com alturas diferentes na mesma pagina.
const CARD_MIN_HEIGHT = 'min-h-[230px] sm:min-h-[260px] md:min-h-[320px] lg:min-h-[340px]'
// Vao entre um card e outro. So aparece durante o arrasto/transicao (em
// repouso o card ocupa a largura toda), e e o que deixa claro que sao dois
// cards separados andando, nao uma imagem escorregando dentro de uma moldura.
const CARD_GAP_PX = 16

function isExternalLink(link: string) {
  return /^https?:\/\//i.test(link)
}

export function HeroSlider({ slides }: { slides: HeroSlideCMS[] }) {
  const [index, setIndex] = useState(0)
  const [dragOffset, setDragOffset] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const prefersReducedMotion = usePrefersReducedMotion()
  const navigate = useNavigate()

  // true quando o gesto que acabou foi um arrasto (nao um toque): o clique que
  // o navegador dispara em seguida nao pode abrir o link do banner.
  const swipedRef = useRef(false)
  const dragStartXRef = useRef(0)
  const dragStartYRef = useRef(0)
  const pointerIdRef = useRef<number | null>(null)
  // Bumped a cada interacao manual (swipe/teclado/bolinha) pra reiniciar o
  // timer de auto-advance -- sem isso o slide trocava sozinho poucos
  // segundos depois do usuario ja ter escolhido um manualmente.
  const [interactionTick, setInteractionTick] = useState(0)

  // O indice da renderizacao anterior. Com track horizontal, voltar do ultimo
  // slide pro primeiro (auto-advance ou swipe) percorreria todos os cards do
  // meio na animacao. Quando o salto e maior que um vizinho, a transicao e
  // desligada e o track pula direto -- o efeito fica igual ao que o fade
  // antigo fazia nessa volta.
  const previousIndexRef = useRef(index)
  const isWrapJump = Math.abs(index - previousIndexRef.current) > 1
  useEffect(() => {
    previousIndexRef.current = index
  }, [index])

  useEffect(() => {
    if (index >= slides.length) setIndex(0)
  }, [slides.length, index])

  // O tempo e do slide que esta na tela, entao isso e um setTimeout que se
  // reagenda a cada troca -- nao um setInterval fixo. Depender de `index` no
  // array de dependencias e o que faz o proximo slide usar a duracao dele, e
  // nao a do primeiro.
  useEffect(() => {
    if (slides.length < 2 || prefersReducedMotion) return
    const seconds = slides[index]?.displayDuration || DEFAULT_DISPLAY_SECONDS
    const id = setTimeout(() => {
      setIndex((prev) => (prev + 1) % slides.length)
    }, seconds * 1000)
    return () => clearTimeout(id)
  }, [slides, index, prefersReducedMotion, interactionTick])

  const goTo = (next: number) => {
    setIndex(((next % slides.length) + slides.length) % slides.length)
    setInteractionTick((t) => t + 1)
  }

  // Impressao por slide, com UM observer pra faixa toda (hook por item nao da:
  // a lista de slides e' dinamica). Os slides fora de vista estao recortados
  // pelo overflow-hidden do container, e o IntersectionObserver leva o recorte
  // do ancestral em conta -- entao so conta o slide realmente visivel, e o
  // vizinho so passa a contar quando o carrossel avanca ate ele.
  const slideRefs = useRef(new Map<string, HTMLElement>())
  const impressoesEnviadas = useRef(new Set<string>())

  const registrarSlide = (id: string, el: HTMLElement | null) => {
    if (el) slideRefs.current.set(id, el)
    else slideRefs.current.delete(id)
  }

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = [...slideRefs.current.entries()].find(([, el]) => el === entry.target)?.[0]
          if (!id || !entry.isIntersecting || impressoesEnviadas.current.has(id)) continue
          impressoesEnviadas.current.add(id)
          cmsAPI.storeBanners.registerImpression(id).catch(() => {})
        }
      },
      { threshold: 0.5 },
    )
    slideRefs.current.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [slides])

  // No iOS WebKit, PointerEvent com setPointerCapture dispara pointercancel
  // assim que o dedo move um pouco, cancelando o arrasto antes do threshold
  // -- eventos de touch nativos (onTouchStart/Move/End) nao sofrem disso.
  // Pointer events seguem cuidando do mouse (desktop); pointerType==='touch'
  // e ignorado aqui pra nao disputar estado com os handlers de touch abaixo
  // (iOS dispara os dois pra um mesmo gesto).
  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    swipedRef.current = false
    if (slides.length < 2 || e.pointerType === 'touch') return
    pointerIdRef.current = e.pointerId
    dragStartXRef.current = e.clientX
    setIsDragging(true)
    // Pode falhar em navegador/dispositivo com suporte parcial a Pointer
    // Events -- degrada bem sem capture (o pointerup so nao dispara fora do
    // elemento durante o arrasto), nao vale derrubar o gesto inteiro por isso.
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // ignorado de proposito
    }
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || !isDragging || pointerIdRef.current !== e.pointerId) return
    setDragOffset(e.clientX - dragStartXRef.current)
  }

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return
    if (!isDragging || pointerIdRef.current !== e.pointerId) return
    const delta = e.clientX - dragStartXRef.current
    if (Math.abs(delta) >= SWIPE_THRESHOLD_PX) {
      swipedRef.current = true
      goTo(index + (delta < 0 ? 1 : -1))
    }
    setIsDragging(false)
    setDragOffset(0)
    pointerIdRef.current = null
  }

  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    swipedRef.current = false
    if (slides.length < 2) return
    const touch = e.touches[0]
    dragStartXRef.current = touch.clientX
    dragStartYRef.current = touch.clientY
    setIsDragging(true)
  }

  const handleTouchMove = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (!isDragging) return
    const touch = e.touches[0]
    const deltaX = touch.clientX - dragStartXRef.current
    const deltaY = touch.clientY - dragStartYRef.current
    if (Math.abs(deltaX) > Math.abs(deltaY)) setDragOffset(deltaX)
  }

  const handleTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (!isDragging) return
    const deltaX = e.changedTouches[0].clientX - dragStartXRef.current
    if (Math.abs(deltaX) >= TOUCH_SWIPE_THRESHOLD_PX) {
      swipedRef.current = true
      goTo(index + (deltaX < 0 ? 1 : -1))
    }
    setIsDragging(false)
    setDragOffset(0)
  }

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (slides.length < 2) return
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      goTo(index + 1)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      goTo(index - 1)
    }
  }

  // Banner so imagem (sem botao): o toque em qualquer ponto do slide abre o
  // destino. Fica no container porque, com setPointerCapture no mouse, o clique
  // pode chegar nele em vez do slide; de qualquer jeito ele borbulha ate aqui.
  // Toque dentro de link/botao (o CTA, ou o link acessivel por teclado) segue o
  // caminho normal deles.
  const isImageOnlyLink = (slide: HeroSlideCMS | undefined) => Boolean(slide && !slide.ctaLabel && slide.link)

  const openImageOnlyLink = (slide: HeroSlideCMS) => {
    cmsAPI.storeBanners.registerClick(slide.id).catch(() => {})
    const link = slide.link as string
    if (isExternalLink(link)) window.open(link, '_blank', 'noopener,noreferrer')
    else navigate(link)
  }

  const handleSlideClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (swipedRef.current) {
      swipedRef.current = false
      return
    }
    if ((e.target as HTMLElement).closest('a,button')) return
    const slide = slides[index]
    if (slide && isImageOnlyLink(slide)) openImageOnlyLink(slide)
  }

  if (slides.length === 0) return null

  const hasDots = slides.length > 1

  // Arrasto acompanha o dedo 1:1 (o track inteiro desliza mostrando o card
  // vizinho), com resistencia so nas pontas, onde nao existe vizinho.
  const isPullingPastStart = index === 0 && dragOffset > 0
  const isPullingPastEnd = index === slides.length - 1 && dragOffset < 0
  const visualDragOffset = isDragging
    ? isPullingPastStart || isPullingPastEnd
      ? dragOffset * EDGE_RESISTANCE
      : dragOffset
    : 0

  // Mesmo CTA do PromoBanner (Home.tsx) -- outline branco com texto vinho.
  const ctaClassName = buttonVariants({
    variant: 'outline',
    size: 'sm',
    className:
      'w-fit whitespace-nowrap border-white bg-white font-bold text-[#5D082A] hover:bg-[#F3E7C9] md:h-12 md:px-5 md:text-sm',
  })

  const renderCta = (slide: HeroSlideCMS, isActive: boolean) => {
    if (!slide.ctaLabel) return null
    // Ja resolvido pelo Home.tsx (resolveBannerLink) antes de virar HeroSlideCMS.
    const link = slide.link || '/mercado'
    // Card fora de vista continua no DOM (e o track que desliza), entao o CTA
    // dele sai da ordem de tabulacao -- senao o Tab levaria o foco pra um
    // botao invisivel e o browser arrastaria o container atras dele.
    const shared = {
      className: ctaClassName,
      tabIndex: isActive ? 0 : -1,
      onClick: () => {
        cmsAPI.storeBanners.registerClick(slide.id).catch(() => {})
      },
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => e.stopPropagation(),
      onTouchStart: (e: ReactTouchEvent<HTMLElement>) => e.stopPropagation(),
    }

    return isExternalLink(link) ? (
      <a href={link} target="_blank" rel="noreferrer" {...shared}>
        {slide.ctaLabel} <ArrowRight size={16} />
      </a>
    ) : (
      <Link to={link} {...shared}>
        {slide.ctaLabel} <ArrowRight size={16} />
      </Link>
    )
  }

  return (
    // Wrapper sem overflow: as bolinhas ficam embaixo do card, na pagina. O
    // overflow-hidden que recorta o track fica so no container do card, senao
    // ele cortaria as bolinhas junto. Regiao/teclado ficam aqui pra que o
    // carrossel e seus controles sejam um bloco so pra leitor de tela; os
    // handlers de arrasto ficam no card, que e o que desliza de fato.
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Slides de destaque"
      tabIndex={hasDots ? 0 : -1}
      onKeyDown={handleKeyDown}
      className="outline-none focus-visible:ring-2 focus-visible:ring-[#D2BB8A] focus-visible:ring-offset-2 rounded-2xl"
    >
      {/* Janela de recorte: borda e cantos ficam em cada card (abaixo), a
          sombra fica AQUI, nao no card. Historico: a sombra morava no card
          e esta div so abria um respiro (-my-N/py-N) pra o overflow-hidden
          nao cortar o esmaecimento dela -- resolvia o corte embaixo, mas o
          carrossel tambem recorta os LADOS (pra escorregar os cards sem
          mostrar o vizinho), e nenhum respiro lateral existe nem pode
          existir sem revelar o card ao lado -- a sombra saia cortada reto
          nas laterais, sem como suavizar (reportado pelo Jonathan,
          11/10/2026). Overflow-hidden NAO corta a propria sombra de quem
          tem a classe -- so corta o conteudo (filhos) que vaza da caixa.
          Por isso a sombra mudou pra esta div (que tem o overflow-hidden)
          em vez do card (filho dela): sai inteira, sem corte em lado
          nenhum, e o recorte horizontal do carrossel continua funcionando
          normal. Sem essa descoberta, py/-my so empurra o problema pra um
          eixo diferente -- nunca cobre os dois ao mesmo tempo. */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={endDrag}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onClick={handleSlideClick}
        className="relative select-none overflow-hidden rounded-2xl shadow-lg touch-pan-y"
      >
      {/* Track: os cards ficam lado a lado e a faixa inteira desliza. O passo
          e a largura do card mais o vao entre eles -- o 100% do translateX
          resolve contra a largura do track (= a do container, ja que os cards
          sao w-full), e o vao precisa entrar somado ou o card iria parando
          progressivamente fora de posicao a cada slide. */}
      <div
        className={`flex w-full ${
          isDragging || prefersReducedMotion || isWrapJump ? '' : 'transition-transform duration-500 ease-out'
        }`}
        style={{
          gap: `${CARD_GAP_PX}px`,
          transform: `translateX(calc(${-index} * (100% + ${CARD_GAP_PX}px) + ${visualDragOffset}px))`,
        }}
      >
        {slides.map((slide, i) => {
          const align = slide.align || 'left'
          const isActive = i === index
          const hasText = bannerHasText(slide)
          const imageOnlyLink = isImageOnlyLink(slide)
          return (
            <div
              key={slide.id}
              ref={(el) => registrarSlide(slide.id, el)}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} de ${slides.length}`}
              aria-hidden={!isActive}
              className={surfaceClasses({
                tone: 'dark',
                // border-0 anula a borda que surfaceClasses traz por padrao: o
                // card e uma foto sangrando ate a borda, e o filete dourado em
                // volta lia como contorno solto em vez de moldura. Sem
                // shadow-lg aqui -- a sombra mora no wrapper (acima), nao em
                // cada card, pra nao ser cortada nas laterais pelo carrossel.
                className: `relative flex w-full shrink-0 select-none flex-col justify-between overflow-hidden rounded-2xl border-0 bg-[#231F20] p-4 sm:p-6 md:p-8 ${CARD_MIN_HEIGHT} ${imageOnlyLink ? 'cursor-pointer' : ''}`,
              })}
            >
              {/* img + div de overlay, mesma montagem do PromoBanner. Como
                  backgroundImage empilhado (gradiente, url) o gradiente e a
                  foto compartilhavam background-size: cover, entao a cor
                  esticava junto com a imagem em vez de cobrir o card inteiro
                  -- em card largo com foto estreita sobrava borda sem tinta.
                  O wrapper absolute e necessario aqui (diferente do
                  PromoBanner, onde o flex-col das 3 zonas e uma div a parte,
                  fora do card): o card em si e o flex-col justify-between,
                  entao sem isso o <picture> do BannerImage (sem position
                  propria) virava um item de flex a mais, com 0px de altura,
                  roubando uma fatia do espaco distribuido pelo
                  justify-between -- empurrava selo/titulo/CTA pra baixo do
                  que deveriam ficar (achado em 11/10/2026, Jonathan reportou
                  o selo "mais pra baixo do que deveria"). */}
              {slide.imageUrl && (
                <div className="absolute inset-0">
                  <BannerImage
                    desktopUrl={slide.imageUrl}
                    mobileUrl={slide.mobileImageUrl}
                    alt={hasText ? '' : slide.alt || ''}
                    align={align}
                    loading={i === 0 ? 'eager' : 'lazy'}
                    fetchPriority={i === 0 ? 'high' : 'auto'}
                    draggable={false}
                  />
                </div>
              )}
              {/* Banner so imagem: sem gradiente, a arte aparece inteira. */}
              {hasText && (
                <div
                  className="absolute inset-0"
                  style={{ background: buildOverlayGradient(slide.overlayColor || '#231F20', align) }}
                />
              )}
              {/* Caminho de teclado/leitor de tela do banner so imagem. O toque
                  e o clique do mouse sao tratados no container (handleSlideClick),
                  por isso este link nao captura ponteiro. */}
              {imageOnlyLink && (
                <Link
                  to={slide.link as string}
                  onClick={(e) => {
                    cmsAPI.storeBanners.registerClick(slide.id).catch(() => {})
                    if (isExternalLink(slide.link as string)) {
                      e.preventDefault()
                      window.open(slide.link as string, '_blank', 'noopener,noreferrer')
                    }
                  }}
                  tabIndex={isActive ? 0 : -1}
                  aria-label={slide.alt || 'Ver oferta'}
                  className="pointer-events-none absolute inset-0 z-20 rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D2BB8A]"
                />
              )}

              {/* O selo acompanha o lado do titulo/CTA, igual ao PromoBanner
                  (utils/bannerCardLayout.ts explica o porque) -- antes ficava
                  sempre fixo a esquerda mesmo com align==='right'. */}
              <div className={`relative z-10 flex items-center justify-between gap-2 ${align === 'right' ? 'flex-row-reverse' : ''}`}>
                <div className="flex flex-wrap items-center gap-1.5 md:gap-2">
                  {slide.tag && (
                    <Badge
                      tone="gold"
                      className="h-auto w-fit border-[#D2BB8A] bg-[#D2BB8A] px-2 py-0.5 text-[10px] text-[#231F20] sm:px-2.5 sm:py-1 sm:text-xs"
                    >
                      {slide.tag}
                    </Badge>
                  )}
                </div>
                {slide.sponsorName && (
                  <span className="shrink-0 whitespace-nowrap rounded-full border border-white/40 bg-black/30 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-white backdrop-blur-sm sm:px-2.5 sm:py-1 sm:text-[11px]">
                    {slide.sponsorName}
                  </span>
                )}
              </div>

              <div className={`relative z-10 max-w-2xl ${BANNER_ALIGN_CLASSES[align]}`}>
                {slide.title && (
                  <h3 className={`${BANNER_TITLE_CLAMP} text-lg font-bold leading-tight text-white luxury-text sm:text-xl md:text-3xl lg:text-4xl`}>
                    {slide.title}
                  </h3>
                )}
                {slide.description && (
                  // Contida em ~2/3 pra nao invadir a foto do produto a direita;
                  // whitespace-pre-line respeita o Enter digitado no admin. A
                  // margem auto acompanha o alinhamento -- sem ela, em
                  // center/right o texto (mais estreito que o bloco) ficaria
                  // preso a esquerda.
                  <p
                    className={`mt-1 ${BANNER_DESCRIPTION_CLAMP} max-w-[75%] whitespace-pre-line text-xs text-white/85 sm:mt-2 sm:text-sm md:max-w-[60%] md:text-base ${BANNER_DESCRIPTION_ALIGN_CLASSES[align]}`}
                  >
                    {slide.description}
                  </p>
                )}
              </div>

              <div className={`relative z-10 flex flex-col ${BANNER_ALIGN_CLASSES[align]}`}>{renderCta(slide, isActive)}</div>
            </div>
          )
        })}
        </div>
      </div>

      {/* Fora do card, sobre o fundo branco da pagina -- por isso vinho em vez
          do dourado que era usado sobre a foto. */}
      {hasDots && (
        <div className="mt-3 flex items-center justify-center gap-2" role="tablist" aria-label="Slides de destaque">
          {slides.map((slide, i) => (
            <button
              key={slide.id}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`Ir para slide ${i + 1}`}
              onClick={() => goTo(i)}
              className={`h-1.5 rounded-full transition-all ${
                i === index ? 'w-6 bg-[#5D082A]' : 'w-1.5 bg-[#5D082A]/25 hover:bg-[#5D082A]/50'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  )
}
