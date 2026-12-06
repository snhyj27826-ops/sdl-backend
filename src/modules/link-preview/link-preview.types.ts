// What a shared link shows: title, text, picture. Rendered as Open Graph and
// Twitter card tags.
export interface PreviewImage {
  url: string;
  width?: number;
  height?: number;
  type?: string;
  alt?: string;
}

export interface PreviewMeta {
  title: string;
  description: string;
  url: string;
  type: 'website' | 'article' | 'profile';
  image: PreviewImage;
  publishedTime?: string;
  modifiedTime?: string;
}
