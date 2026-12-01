import { useState } from 'react';
import { Input } from 'antd';
import { sanitizeNumericText, formatThousands } from './inputNormalizers';

const toText = (value, decimals) => {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return decimals > 0 ? String(n) : String(Math.trunc(n));
};

/**
 * Ô nhập số cho form tư vấn: chặn chữ/ký tự lạ và số vượt `max` ngay khi gõ hoặc dán
 * (InputNumber của antd cho gõ tự do rồi mới sửa khi rời ô).
 * Trả về cho onChange một số, hoặc null khi ô trống.
 */
const NumericInput = ({
  value,
  onChange,
  max = Infinity,
  decimals = 0,
  thousands = false,
  ...rest
}) => {
  const [text, setText] = useState(() => toText(value, decimals));
  const [lastValue, setLastValue] = useState(value);

  // Đồng bộ khi giá trị đổi từ bên ngoài (VD: reset form)
  if (value !== lastValue) {
    setLastValue(value);
    const current = text === '' ? null : Number(text);
    const incoming = value === '' || value === undefined ? null : value;
    if (current !== incoming) setText(toText(value, decimals));
  }

  const handleChange = (e) => {
    const raw = thousands ? e.target.value.replace(/\./g, '') : e.target.value;
    const clean = sanitizeNumericText(raw, { decimals, max });
    setText(clean);
    const next = clean === '' ? null : Number(clean);
    setLastValue(next);
    if (onChange) onChange(next);
  };

  return (
    <Input
      {...rest}
      inputMode={decimals > 0 ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={thousands ? formatThousands(text) : text}
      onChange={handleChange}
    />
  );
};

export default NumericInput;
