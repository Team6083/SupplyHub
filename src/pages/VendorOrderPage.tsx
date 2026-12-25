import { useParams } from 'react-router';
import { VendorOrderView } from '../features/orders/VendorOrderView';

export function VendorOrderPage() {
  const { id } = useParams();
  // Keyed: nothing typed for, or remembered about, one order carries over to another.
  return <VendorOrderView key={id} id={id ?? ''} />;
}
