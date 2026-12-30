import { useCallback, useEffect } from 'react'
import { useDropzone } from 'react-dropzone'
import './ImageUpload.css'

function ImageUpload({ onImageUpload, uploadedImages, onClear, onChange, onLibrary, maxImages = 2 }) {
  const imageCount = uploadedImages.length
  const remaining = Math.max(0, maxImages - imageCount)
  const onDrop = useCallback((acceptedFiles) => {
    for (const file of acceptedFiles.slice(0, remaining)) {
      onImageUpload(file)
    }
  }, [onImageUpload, remaining])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    noClick: remaining === 0,
    noKeyboard: remaining === 0,
    accept: {
      'image/*': ['.png', '.jpg', '.jpeg', '.gif', '.webp']
    },
    multiple: true
  })

  useEffect(() => {
    const handlePaste = (event) => {
      const clipboardFiles = Array.from(event.clipboardData?.files || [])
      const itemFiles = Array.from(event.clipboardData?.items || [])
        .filter((item) => item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter(Boolean)
      const imageFiles = (clipboardFiles.length > 0 ? clipboardFiles : itemFiles)
        .filter((file) => file.type.startsWith('image/'))
      if (imageFiles.length === 0 || remaining === 0) return

      event.preventDefault()
      onDrop(imageFiles)
    }

    // Listen on the document so pasting works even when the dropzone itself
    // does not have keyboard focus (for example after copying a screenshot).
    document.addEventListener('paste', handlePaste)
    return () => document.removeEventListener('paste', handlePaste)
  }, [onDrop, remaining])

  if (onChange) return <div className="reference-section">
    <div className="reference-heading"><h2>References · {imageCount}/{maxImages}</h2>
      <button disabled={!remaining} onClick={onLibrary}>Library</button>
    </div>
    <div className="reference-strip">
      {uploadedImages.map((image, index) => <div key={image.id} className="reference-tile"
        draggable onDragStart={e => e.dataTransfer.setData('application/x-peel-id', image.id)}
        onDragOver={e => e.preventDefault()} onDrop={e => {
          const id = e.dataTransfer.getData('application/x-peel-id')
          const from = uploadedImages.findIndex(item => item.id === id)
          if (from < 0) return
          e.preventDefault()
          const next = [...uploadedImages]
          next.splice(index, 0, ...next.splice(from, 1))
          onChange(next)
        }}>
        {image.preview && <img draggable={false} src={image.preview} alt={'Reference ' + (index + 1)} />}
        <span>{index + 1}</span>
        <button aria-label={'Remove reference ' + (index + 1)} onClick={() => onClear(index)}>×</button>
        <input aria-label={'Label for reference ' + (index + 1)} placeholder="Label" value={image.label || ''}
          onChange={e => onChange(uploadedImages.map(item => item === image ? { ...item, label: e.target.value } : item))} />
      </div>)}
      {remaining > 0 && <div {...getRootProps()} className={'dropzone' + (isDragActive ? ' active' : '')}>
        <input {...getInputProps()} />{imageCount ? '+' : '+  Drop, paste or choose images'}
      </div>}
    </div>
  </div>

  return (
    <div className="image-upload-container">
      <h2>Input Images {imageCount > 0 && `(${imageCount}/${maxImages})`}</h2>
      <div
        {...getRootProps()}
        className={`dropzone ${isDragActive && remaining > 0 ? 'active' : ''} ${imageCount > 1 ? 'has-multiple-images' : ''} ${remaining === 0 ? 'full' : ''}`}
      >
        <input {...getInputProps()} />
        {imageCount > 0 ? (
          <div className="images-preview-container">
            {uploadedImages.map((img, index) => (
              <div key={index} className="image-preview-item">
                <div className="image-preview-label">Image {index + 1}</div>
                <div className="image-preview-wrapper">
                  {img.preview ? <img
                    src={img.preview}
                    alt={`Uploaded ${index + 1}`}
                    className="image-preview"
                  /> : <p role="status">Loading reference…</p>}
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onClear(index)
                    }}
                    className="clear-button"
                  >
                    Clear
                  </button>
                </div>
              </div>
            ))}
            {remaining > 0 && (
              <div className="dropzone-text-more">
                <p>Drop or select {remaining === 1 ? 'one more image' : `up to ${remaining} more images`}</p>
              </div>
            )}
          </div>
        ) : (
          <div className="dropzone-content">
            <p className="dropzone-text">
              {isDragActive
                ? 'Drop the images here...'
                : `Drag & drop up to ${maxImages} images, paste from clipboard, or click to select`}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

export default ImageUpload

