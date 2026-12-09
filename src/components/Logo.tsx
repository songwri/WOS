/** WOS 심볼: 첨부 로고를 벡터로 옮김 (블루·화이트·오렌지 세 획, 30°/60° 등각 기하) */
export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="360 470 1210 1000" aria-label="WOS" role="img">
      <g fill="none" strokeWidth={118} strokeLinejoin="round" strokeLinecap="butt">
        <path d="M748 640 L452 812 L730 1322 L884 1112" stroke="#1e8fff" />
        <path d="M694 1030 L965 606 L1236 1030" stroke="#f4f6fa" />
        <path d="M930 908 L1200 1322 L1482 812 L1184 640" stroke="#ff6d0f" />
      </g>
    </svg>
  )
}
