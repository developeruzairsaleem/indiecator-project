import { ImageResponse } from 'next/og'

export const size = {
  width: 64,
  height: 64,
}

export const contentType = 'image/png'

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'transparent',
        }}
      >
        <div
          style={{
            width: '18px',
            height: '50px',
            borderRadius: '999px',
            background: '#56ca60',
            transform: 'rotate(24deg)',
          }}
        />
      </div>
    ),
    size
  )
}
